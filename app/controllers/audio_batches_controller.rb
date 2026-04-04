class AudioBatchesController < ApplicationController
  def create
    lines = params[:input_text].to_s.split("\n").map(&:strip).reject(&:blank?)

    if lines.empty?
      redirect_to audios_path, alert: "Vui lòng nhập nội dung văn bản"
      return
    end

    batch = current_user.audio_batches.build(
      voice_code:  params[:voice_code],
      speed_rate:  params[:speed_rate] || "1.0",
      total_items: lines.size,
      status:      "pending"
    )

    unless batch.save
      redirect_to audios_path, alert: batch.errors.full_messages.to_sentence
      return
    end

    lines.each_with_index do |line, idx|
      batch.audio_batch_items.create!(
        position:   idx + 1,
        input_text: line,
        voice_code: batch.voice_code,
        speed_rate: batch.speed_rate,
        status:     "pending"
      )
    end

    ProcessAudioBatchJob.perform_later(batch.id)

    respond_to do |format|
      format.html { redirect_to audios_path }
      format.turbo_stream do
        render turbo_stream: [
          turbo_stream.prepend("audio_batches_list",
            partial: "audio_batches/audio_batch",
            locals:  { batch: batch }),
          turbo_stream.replace("audio_batches_empty", html: "")
        ]
      end
    end
  end

  def show
    @batch = current_user.audio_batches.find(params[:id])
  end

  def merge
    batch = current_user.audio_batches.find(params[:id])

    unless batch.success?
      render turbo_stream: turbo_stream.replace(
        "batch_merge_#{batch.id}",
        partial: "audio_batches/merge_section",
        locals:  { batch: batch, merge_state: :error, merge_payload: "Batch chưa hoàn thành" }
      )
      return
    end

    clip_duration = params[:clip_duration].to_i
    clip_duration = 8 unless [6, 8, 10].include?(clip_duration)

    MergeAudioBatchJob.perform_later(batch.id, clip_duration: clip_duration)

    render turbo_stream: turbo_stream.replace(
      "batch_merge_#{batch.id}",
      partial: "audio_batches/merge_section",
      locals:  { batch: batch, merge_state: :merging, merge_payload: "Đang nối audio..." }
    )
  end

  def retry_item
    item = AudioBatchItem
             .joins(:audio_batch)
             .where(audio_batches: { user_id: current_user.id })
             .find(params[:item_id])

    item.update!(status: "pending")
    batch = item.audio_batch
    batch.update!(
      status: "pending",
      done_items: batch.audio_batch_items.where(status: "success").count
    )

    ProcessAudioBatchJob.perform_later(batch.id)

    respond_to do |format|
      format.html { redirect_to audios_path, notice: "Đang thử lại..." }
      format.turbo_stream do
        render turbo_stream: turbo_stream.replace(
          "item_#{item.id}",
          partial: "audio_batch_items/audio_batch_item",
          locals:  { item: item.reload, audio: nil }
        )
      end
    end
  end
end
