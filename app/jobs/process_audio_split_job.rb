require "open3"
require "zip"

class ProcessAudioSplitJob < ApplicationJob
  queue_as :default

  BREAK_SILENCE_DURATION = 2.8
  PRIMARY_SILENCE_DURATION = 0.28
  FALLBACK_SILENCE_DURATION = 0.18

  def perform(audio_split_id)
    audio_split = AudioSplit.find(audio_split_id)
    return unless audio_split.pending?

    audio_split.update!(status: "processing", done_items: 0, error_message: nil)
    ffmpeg = binary_path("FFMPEG_PATH", "ffmpeg", "/opt/homebrew/bin/ffmpeg")
    ffprobe = binary_path("FFPROBE_PATH", "ffprobe", "/opt/homebrew/bin/ffprobe")

    source_attachments = audio_split.source_audios.attachments.order(:id).to_a
    source_ranges = source_attachments.map do |attachment|
      attachment.blob.open do |source_file|
        duration = audio_duration(ffprobe, source_file.path)
        {
          attachment_id: attachment.id,
          ranges: segment_ranges(ffmpeg, source_file.path, duration)
        }
      end
    end

    total_ranges = source_ranges.sum { |source_range| source_range[:ranges].size }
    ensure_segments!(audio_split, total_ranges)

    Dir.mktmpdir("audio_split_#{audio_split.id}_") do |tmpdir|
      output_paths = []
      segments = audio_split.audio_split_segments.order(:position).to_a
      output_index = 0

      source_ranges.each do |source_range|
        attachment = source_attachments.find { |item| item.id == source_range[:attachment_id] }

        attachment.blob.open do |source_file|
          source_range[:ranges].each do |range|
            segment = segments.fetch(output_index)
            output_path = File.join(tmpdir, "#{segment.position}.mp3")

            segment.update!(
              status: "processing",
              start_seconds: range[:start],
              end_seconds: range[:end],
              error_message: nil
            )

            cut_audio(ffmpeg, source_file.path, output_path, range[:start], range[:end])

            segment.audio_file.attach(
              io: File.open(output_path, "rb"),
              filename: "#{segment.position}.mp3",
              content_type: "audio/mpeg"
            )
            segment.update!(status: "completed")
            audio_split.increment!(:done_items)
            output_paths << output_path
            output_index += 1
          end
        end
      end

      attach_zip(audio_split, output_paths, tmpdir)
    end

    audio_split.update!(status: "completed")
  rescue => e
    Rails.logger.error "[ProcessAudioSplitJob] #{e.full_message}"
    audio_split ||= AudioSplit.find_by(id: audio_split_id)
    audio_split&.update!(status: "failed", error_message: e.message)
  end

  private

  def binary_path(env_key, executable, fallback)
    ENV.fetch(env_key) { `which #{executable}`.strip.presence || fallback }
  end

  def audio_duration(ffprobe, source_path)
    stdout, stderr, status = Open3.capture3(
      ffprobe,
      "-v", "error",
      "-show_entries", "format=duration",
      "-of", "default=noprint_wrappers=1:nokey=1",
      source_path
    )

    raise "Cannot read source audio duration: #{stderr.lines.last&.strip}" unless status.success?

    duration = stdout.to_f
    raise "Source audio duration is empty" unless duration.positive?

    duration
  end

  def segment_ranges(ffmpeg, source_path, duration)
    break_marker_ranges(ffmpeg, source_path, duration)
  end

  def break_marker_ranges(ffmpeg, source_path, duration)
    break_silences = detect_silences(ffmpeg, source_path, min_duration: BREAK_SILENCE_DURATION)
    return [{ start: 0.0, end: duration.round(3) }] if break_silences.empty?

    ranges = []
    cursor = 0.0

    break_silences.each do |silence|
      ranges << { start: cursor.round(3), end: silence[:start].round(3) }
      cursor = silence[:end]
    end

    ranges << { start: cursor.round(3), end: duration.round(3) }
    ranges.reject { |range| (range[:end] - range[:start]) <= 0.05 }
  end

  def ensure_segments!(audio_split, total_ranges)
    if audio_split.audio_split_segments.exists?
      if audio_split.audio_split_segments.count != total_ranges
        raise "Số segment output detect được là #{total_ranges}, nhưng prompt count là #{audio_split.audio_split_segments.count}. Hãy kiểm tra <break time=\"4.0s\" /> giữa từng prompt trong các file audio."
      end
    else
      total_ranges.times do |index|
        audio_split.audio_split_segments.create!(
          position: index + 1,
          prompt_text: "Segment #{index + 1}",
          status: "pending"
        )
      end
    end

    audio_split.update!(total_items: total_ranges)
  end

  def silence_aligned_boundaries(ffmpeg, source_path, prompt_lines, duration)
    expected_boundaries = proportional_boundaries(prompt_lines, duration)
    silences = detect_silences(ffmpeg, source_path, min_duration: PRIMARY_SILENCE_DURATION)
    silences = detect_silences(ffmpeg, source_path, min_duration: FALLBACK_SILENCE_DURATION) if silences.size < expected_boundaries.size

    return expected_boundaries if silences.empty?

    min_segment_duration = [0.35, duration / (prompt_lines.size * 12.0)].max
    max_distance = [2.5, duration / (prompt_lines.size * 2.0)].max
    previous_boundary = 0.0

    expected_boundaries.map.with_index do |expected, index|
      max_boundary = duration - ((expected_boundaries.size - index) * min_segment_duration)
      lower_bound = previous_boundary + min_segment_duration
      upper_bound = [max_boundary, expected + max_distance].min

      candidate = silences
        .select { |silence| silence[:point] > lower_bound && silence[:point] < upper_bound }
        .min_by { |silence| boundary_score(silence, expected, max_distance) }

      boundary = candidate && (candidate[:point] - expected).abs <= max_distance ? candidate[:point] : expected
      boundary = [[boundary, lower_bound].max, max_boundary].min
      previous_boundary = boundary
    end
  end

  def boundary_score(silence, expected, max_distance)
    distance_score = (silence[:point] - expected).abs / max_distance
    duration_bonus = [silence[:duration], 0.8].min * 1.4

    [distance_score - duration_bonus, (silence[:point] - expected).abs]
  end

  def proportional_boundaries(prompt_lines, duration)
    weights = prompt_lines.map { |line| [line.to_s.length, 1].max }
    total_weight = weights.sum.to_f
    cursor = 0.0

    weights[0...-1].map do |weight|
      cursor += duration * weight / total_weight
      cursor
    end
  end

  def detect_silences(ffmpeg, source_path, min_duration:)
    _stdout, stderr, status = Open3.capture3(
      ffmpeg,
      "-hide_banner",
      "-i", source_path,
      "-af", "silencedetect=noise=-35dB:d=#{min_duration}",
      "-f", "null",
      "-"
    )

    return [] unless status.success?

    parse_silences(stderr)
  end

  def parse_silences(output)
    starts = []
    silences = []

    output.each_line do |line|
      if (match = line.match(/silence_start:\s*([0-9.]+)/))
        starts << match[1].to_f
      elsif (match = line.match(/silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/))
        start_at = starts.shift
        next unless start_at

        end_at = match[1].to_f
        silence_duration = match[2].to_f
        point = start_at + (silence_duration / 2.0)
        silences << { start: start_at, end: end_at, duration: silence_duration, point: point }
      end
    end

    silences
  end

  def cut_audio(ffmpeg, source_path, output_path, start_at, end_at)
    duration = end_at - start_at
    raise "Invalid segment duration" unless duration.positive?

    _stdout, stderr, status = Open3.capture3(
      ffmpeg,
      "-y",
      "-ss", start_at.to_s,
      "-i", source_path,
      "-t", duration.to_s,
      "-vn",
      "-codec:a", "libmp3lame",
      "-q:a", "2",
      output_path
    )

    return if status.success?

    raise "ffmpeg split failed: #{stderr.lines.last&.strip}"
  end

  def attach_zip(audio_split, output_paths, tmpdir)
    zip_path = File.join(tmpdir, "audio_split_#{audio_split.id}.zip")

    Zip::File.open(zip_path, create: true) do |zip|
      output_paths.each do |path|
        zip.add(File.basename(path), path)
      end
    end

    audio_split.zip_archive.attach(
      io: File.open(zip_path, "rb"),
      filename: "audio_split_#{audio_split.id}.zip",
      content_type: "application/zip"
    )
  end
end
