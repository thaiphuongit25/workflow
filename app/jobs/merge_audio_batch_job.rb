require "open3"
require "net/http"
require "uri"

class MergeAudioBatchJob < ApplicationJob
  queue_as :default

  ALLOWED_DURATIONS = [6, 8, 10].freeze

  def perform(audio_batch_id, clip_duration: 8)
    batch = AudioBatch.find(audio_batch_id)
    return unless batch.success?

    clip_duration = 8 unless ALLOWED_DURATIONS.include?(clip_duration.to_i)
    clip_duration = clip_duration.to_i

    broadcast_merge_status(batch, :merging, "Đang tải và xử lý audio...")

    items = batch.audio_batch_items.where(status: "success").order(:position)

    if items.empty?
      broadcast_merge_status(batch, :error, "Không có audio để nối")
      return
    end

    ffmpeg = ENV.fetch("FFMPEG_PATH") { `which ffmpeg`.strip.presence || "/opt/homebrew/bin/ffmpeg" }

    Dir.mktmpdir("merge_#{batch.id}_") do |tmpdir|
      # 1. Download each file
      raw_files = items.filter_map.with_index do |item, idx|
        path = File.join(tmpdir, "raw_#{idx + 1}.mp3")
        download_file(item.file_url, path)
        path
      rescue => e
        Rails.logger.error "[MergeAudioBatchJob] Download failed #{item.file_url}: #{e.message}"
        nil
      end

      if raw_files.size != items.size
        broadcast_merge_status(batch, :error, "Tải file thất bại")
        return
      end

      broadcast_merge_status(batch, :merging, "Đang normalize từng clip (#{clip_duration}s)...")

      # 2. Normalize each clip to exactly clip_duration seconds
      normalized_files = raw_files.map.with_index do |raw, idx|
        out = File.join(tmpdir, "norm_#{idx + 1}.mp3")
        normalize_clip(ffmpeg, raw, out, clip_duration)
        out
      end

      broadcast_merge_status(batch, :merging, "Đang nối #{normalized_files.size} clips...")

      # 3. Concat all normalized clips
      list_path   = File.join(tmpdir, "list.txt")
      output_path = File.join(tmpdir, "merged.mp3")
      File.write(list_path, normalized_files.map { |f| "file '#{f}'" }.join("\n"))

      _, stderr, status = Open3.capture3(
        ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", list_path, "-acodec", "copy", output_path
      )

      unless status.success?
        Rails.logger.error "[MergeAudioBatchJob] concat failed:\n#{stderr}"
        broadcast_merge_status(batch, :error, "Lỗi nối file: #{stderr.lines.last&.strip}")
        return
      end

      # 4. Upload to ActiveStorage
      blob = ActiveStorage::Blob.create_and_upload!(
        io:           File.open(output_path),
        filename:     "merged_batch_#{batch.id}_#{clip_duration}s.mp3",
        content_type: "audio/mpeg"
      )

      merged_url = Rails.application.routes.url_helpers
                        .rails_blob_url(blob, host: "localhost:3000")

      batch.update!(merged_url: merged_url)
      broadcast_merge_status(batch, :done, merged_url)
    end
  rescue => e
    Rails.logger.error "[MergeAudioBatchJob] Error: #{e.full_message}"
    broadcast_merge_status(AudioBatch.find_by(id: audio_batch_id), :error, e.message)
  end

  private

  # Normalize a single mp3 to exactly `duration` seconds:
  # - shorter: pad silence at the end
  # - longer:  trim to duration
  def normalize_clip(ffmpeg, input, output, duration)
    # atrim ensures max duration, apad+atrim ensures exact duration
    filter = "atrim=0:#{duration},apad=pad_dur=#{duration},atrim=0:#{duration}"

    _, stderr, status = Open3.capture3(
      ffmpeg, "-y", "-i", input,
      "-af", filter,
      "-ar", "48000",   # normalize sample rate
      "-ac", "1",       # mono (matches Vbee output)
      output
    )

    unless status.success?
      raise "ffmpeg normalize failed for #{input}:\n#{stderr.lines.last&.strip}"
    end
  end

  def download_file(url, dest_path)
    uri   = URI.parse(url)
    limit = 5

    loop do
      raise "Too many redirects" if (limit -= 1) < 0

      Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https",
                      open_timeout: 10, read_timeout: 30) do |http|
        response = http.get(uri.request_uri)
        case response
        when Net::HTTPSuccess
          File.open(dest_path, "wb") { |f| f.write(response.body) }
          return dest_path
        when Net::HTTPRedirection
          uri = URI.parse(response["location"])
        else
          raise "HTTP #{response.code} downloading #{url}"
        end
      end
    end
  end

  def broadcast_merge_status(batch, state, payload)
    return unless batch
    Turbo::StreamsChannel.broadcast_replace_to(
      "audio_batch_#{batch.id}",
      target:  "batch_merge_#{batch.id}",
      partial: "audio_batches/merge_section",
      locals:  { batch: batch, merge_state: state, merge_payload: payload }
    )
  end
end
