class ProcessAudioBatchJob < ApplicationJob
  queue_as :default

  def perform(audio_batch_id)
    batch = AudioBatch.find(audio_batch_id)
    return unless batch.pending?

    credential = batch.user.api_credential
    unless credential&.token_present?
      batch.update!(status: "failed")
      broadcast_progress(batch)
      return
    end

    batch.update!(status: "processing")
    broadcast_progress(batch)

    service = VbeeApiService.new(credential)

    batch.audio_batch_items.order(:position).each do |item|
      next unless item.pending?

      item.update!(status: "processing")
      broadcast_item(batch, item, nil)

      begin
        result = service.create_audio(
          input_text: item.input_text,
          voice_code: item.voice_code,
          speed_rate: item.speed_rate
        )

        item.update!(
          status:     "success",
          file_url:   result[:audio_link],
          request_id: result[:request_id]
        )

        audio = Audio.create!(
          user:        batch.user,
          audio_batch: batch,
          input_text:  item.input_text,
          voice_code:  item.voice_code,
          speed_rate:  item.speed_rate,
          file_url:    result[:audio_link],
          request_id:  result[:request_id],
          position:    item.position
        )

        batch.increment!(:done_items)
        broadcast_item(batch, item, audio)
        broadcast_progress(batch.reload)

      rescue VbeeApiError => e
        item.update!(status: "failed", error_message: e.message)
        batch.update!(status: "failed")
        broadcast_item(batch, item, nil)
        broadcast_progress(batch.reload)
        return
      end
    end

    batch.update!(status: "success")
    broadcast_progress(batch.reload)

    # Show merge button now that batch is complete
    Turbo::StreamsChannel.broadcast_replace_to(
      "audio_batch_#{batch.id}",
      target:  "batch_merge_#{batch.id}",
      partial: "audio_batches/merge_section",
      locals:  { batch: batch.reload, merge_state: :initial, merge_payload: nil }
    )
  end

  private

  def broadcast_item(batch, item, audio)
    Turbo::StreamsChannel.broadcast_replace_to(
      "audio_batch_#{batch.id}",
      target:  "item_#{item.id}",
      partial: "audio_batch_items/audio_batch_item",
      locals:  { item: item, audio: audio }
    )
  end

  def broadcast_progress(batch)
    Turbo::StreamsChannel.broadcast_replace_to(
      "audio_batch_#{batch.id}",
      target:  "batch_progress_#{batch.id}",
      partial: "audio_batches/progress",
      locals:  { batch: batch }
    )
  end
end
