class AudioSplitsController < ApplicationController
  before_action :set_audio_split, only: %i[show outputs]

  def new
    @audio_split = current_user.audio_splits.build
  end

  def create
    prompt_lines = parse_prompt_lines(params[:prompt_text])
    @audio_split = current_user.audio_splits.build(
      prompt_lines: prompt_lines,
      total_items: prompt_lines.size,
      status: "pending"
    )
    @audio_split.source_audios.attach(params[:source_audios]) if params[:source_audios].present?

    unless @audio_split.save
      render :new, status: :unprocessable_entity
      return
    end

    prompt_lines.each_with_index do |prompt_text, index|
      @audio_split.audio_split_segments.create!(
        position: index + 1,
        prompt_text: prompt_text,
        status: "pending"
      )
    end

    ProcessAudioSplitJob.perform_later(@audio_split.id)
    redirect_to audio_split_path(@audio_split), notice: "Audio split job đã được tạo."
  end

  def show
  end

  def outputs
    render json: {
      id: @audio_split.id,
      status: @audio_split.status,
      prompt_count: @audio_split.total_items,
      progress_percent: @audio_split.progress_percent,
      error_message: @audio_split.error_message,
      zip_url: @audio_split.zip_archive.attached? ? url_for(@audio_split.zip_archive) : nil,
      files: output_files
    }
  end

  private

  def set_audio_split
    @audio_split = current_user.audio_splits.find(params[:id])
  end

  def parse_prompt_lines(text)
    text.to_s.split("\n").map(&:strip).reject(&:blank?)
  end

  def output_files
    @audio_split.audio_split_segments.order(:position).filter_map do |segment|
      next unless segment.audio_file.attached?

      {
        position: segment.position,
        filename: segment.audio_file.filename.to_s,
        url: url_for(segment.audio_file),
        content_type: segment.audio_file.content_type
      }
    end
  end
end
