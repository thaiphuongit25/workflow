class AudiosController < ApplicationController
  def index
    @audio_batches = []
    @credential    = current_user.api_credential
    @languages     = Language.all
    @voice_ownerships = VoiceOwnership.all
  end

  # GET /audios/voices?voice_ownership=VBEE&language_code=vi-VN&code=
  def voices
    credential = current_user.api_credential
    unless credential&.token_present?
      render json: { error: "Chưa cấu hình API credentials" }, status: :unprocessable_entity
      return
    end

    service = VbeeApiService.new(credential)
    voices  = service.get_voices(
      voice_ownership: params[:voice_ownership] || "VBEE",
      language_code:   params[:language_code]   || "vi-VN",
      code:            params[:code]
    )

    render json: voices
  rescue VbeeApiError => e
    render json: { error: e.message }, status: :unprocessable_entity
  end
end
