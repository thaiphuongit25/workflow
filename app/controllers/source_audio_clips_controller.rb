require "open3"

class SourceAudioClipsController < ApplicationController
  CLIP_SECONDS = {
    "head" => 6,
    "middle" => 6,
    "tail" => 6,
    "middle_7" => 7,
    "middle_10" => 10
  }.freeze

  def create
    uploaded_audio = params.require(:audio)
    clip_mode = params.require(:clip_mode)

    if clip_mode == "keep"
      uploaded_audio.tempfile.rewind
      extension = File.extname(uploaded_audio.original_filename).presence || ".wav"
      response.set_header("X-Output-Extension", extension)
      response.set_header("X-Audio-Processed", "false")
      send_data(
        uploaded_audio.tempfile.read,
        filename: "source#{extension}",
        type: uploaded_audio.content_type.presence || "application/octet-stream",
        disposition: "inline"
      )
      return
    end

    seconds = CLIP_SECONDS.fetch(clip_mode)
    input_path = uploaded_audio.tempfile.path

    Dir.mktmpdir("source_audio_clip_") do |tmpdir|
      output_path = File.join(tmpdir, "clip.wav")
      fit_audio(input_path, output_path, seconds)

      response.set_header("X-Output-Extension", ".wav")
      response.set_header("X-Audio-Processed", "true")
      send_data File.binread(output_path), type: "audio/wav", filename: "clip.wav", disposition: "inline"
    end
  rescue KeyError
    render plain: "Invalid clip mode", status: :unprocessable_entity
  rescue => e
    Rails.logger.error "[SourceAudioClipsController] #{e.full_message}"
    render plain: e.message, status: :unprocessable_entity
  end

  private

  def ffmpeg_path
    ENV.fetch("FFMPEG_PATH") { `which ffmpeg`.strip.presence || "/opt/homebrew/bin/ffmpeg" }
  end

  def fit_audio(input_path, output_path, seconds)
    _stdout, stderr, status = Open3.capture3(
      ffmpeg_path,
      "-y",
      "-stream_loop", "-1",
      "-i", input_path,
      "-t", seconds.to_s,
      "-map", "0:a:0",
      "-c:a", "pcm_s16le",
      output_path
    )

    raise "ffmpeg audio format failed: #{stderr.lines.last&.strip}" unless status.success?
  end
end
