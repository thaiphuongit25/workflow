require "open3"

class SplitVideosController < ApplicationController
  MIN_SPLIT_SECONDS = 1
  MAX_SPLIT_SECONDS = 3_600

  def show
  end

  def create
    uploaded_video = params.require(:video)
    split_seconds = normalized_split_seconds
    input_path = uploaded_video.tempfile.path
    duration = video_duration(input_path)
    extension = output_extension(uploaded_video.original_filename)

    if duration <= split_seconds
      uploaded_video.tempfile.rewind
      response.set_header("X-Video-Processed", "false")
      response.set_header("X-Video-Duration", duration.to_s)
      send_data(
        uploaded_video.tempfile.read,
        filename: uploaded_video.original_filename,
        type: uploaded_video.content_type.presence || "application/octet-stream",
        disposition: "inline"
      )
      return
    end

    Dir.mktmpdir("split_video_") do |tmpdir|
      output_path = File.join(tmpdir, "split#{extension}")
      cut_video(input_path, output_path, middle_start(duration, split_seconds), split_seconds)

      response.set_header("X-Video-Processed", "true")
      response.set_header("X-Video-Duration", duration.to_s)
      send_data(
        File.binread(output_path),
        filename: uploaded_video.original_filename,
        type: content_type_for(extension),
        disposition: "inline"
      )
    end
  rescue ActionController::ParameterMissing => e
    render plain: e.message, status: :bad_request
  rescue => e
    Rails.logger.error "[SplitVideosController] #{e.full_message}"
    render plain: e.message, status: :unprocessable_entity
  end

  private

  def normalized_split_seconds
    seconds = params.require(:seconds).to_f
    unless seconds.between?(MIN_SPLIT_SECONDS, MAX_SPLIT_SECONDS)
      raise ArgumentError, "Seconds must be between #{MIN_SPLIT_SECONDS} and #{MAX_SPLIT_SECONDS}"
    end

    seconds
  end

  def ffmpeg_path
    ENV.fetch("FFMPEG_PATH") { `which ffmpeg`.strip.presence || "/opt/homebrew/bin/ffmpeg" }
  end

  def ffprobe_path
    ENV.fetch("FFPROBE_PATH") { `which ffprobe`.strip.presence || "/opt/homebrew/bin/ffprobe" }
  end

  def video_duration(input_path)
    stdout, stderr, status = Open3.capture3(
      ffprobe_path,
      "-v", "error",
      "-show_entries", "format=duration",
      "-of", "default=noprint_wrappers=1:nokey=1",
      input_path
    )

    raise "Cannot read video duration: #{stderr.lines.last&.strip}" unless status.success?

    duration = stdout.to_f
    raise "Video duration is empty" unless duration.positive?

    duration
  end

  def middle_start(duration, seconds)
    [(duration - seconds) / 2, 0].max.ceil
  end

  def cut_video(input_path, output_path, start_at, seconds)
    _stdout, stderr, status = Open3.capture3(
      ffmpeg_path,
      "-y",
      "-ss", start_at.to_s,
      "-i", input_path,
      "-t", seconds.to_s,
      "-map", "0:v:0",
      "-map", "0:a?",
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-pix_fmt", "yuv420p",
      "-c:a", "aac",
      "-movflags", "+faststart",
      output_path
    )

    raise "ffmpeg split failed: #{stderr.lines.last&.strip}" unless status.success?
  end

  def output_extension(filename)
    extension = File.extname(filename.to_s).downcase
    %w[.mp4 .mov].include?(extension) ? extension : ".mp4"
  end

  def content_type_for(extension)
    extension == ".mov" ? "video/quicktime" : "video/mp4"
  end
end
