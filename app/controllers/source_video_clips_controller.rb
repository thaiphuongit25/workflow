require "open3"

class SourceVideoClipsController < ApplicationController
  CLIP_SECONDS = {
    "head" => 6,
    "middle" => 6,
    "tail" => 6,
    "middle_7" => 7,
    "middle_10" => 10
  }.freeze

  def create
    uploaded_video = params.require(:video)
    clip_mode = params.require(:clip_mode)
    seconds = CLIP_SECONDS.fetch(clip_mode)
    input_path = uploaded_video.tempfile.path
    duration = video_duration(input_path)

    if duration <= seconds
      uploaded_video.tempfile.rewind
      response.set_header("X-Output-Extension", File.extname(uploaded_video.original_filename).presence || ".mp4")
      response.set_header("X-Video-Processed", "false")
      send_data(
        uploaded_video.tempfile.read,
        filename: "source#{File.extname(uploaded_video.original_filename)}",
        type: uploaded_video.content_type.presence || "application/octet-stream",
        disposition: "inline"
      )
      return
    end

    Dir.mktmpdir("source_video_clip_") do |tmpdir|
      output_path = File.join(tmpdir, "clip.mp4")
      cut_video(input_path, output_path, clip_start(duration, clip_mode, seconds), seconds)

      response.set_header("X-Output-Extension", ".mp4")
      response.set_header("X-Video-Processed", "true")
      send_data File.binread(output_path), type: "video/mp4", filename: "clip.mp4", disposition: "inline"
    end
  rescue KeyError
    render plain: "Invalid clip mode", status: :unprocessable_entity
  rescue => e
    Rails.logger.error "[SourceVideoClipsController] #{e.full_message}"
    render plain: e.message, status: :unprocessable_entity
  end

  private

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

  def clip_start(duration, clip_mode, seconds)
    case clip_mode
    when "middle_10"
      [(duration - seconds) / 2, 0].max.ceil
    when "middle_7"
      [(duration - seconds) / 2, 0].max
    when "middle"
      [(duration - seconds) / 2, 0].max
    when "tail"
      [duration - seconds, 0].max
    else
      0
    end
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

    raise "ffmpeg cut failed: #{stderr.lines.last&.strip}" unless status.success?
  end
end
