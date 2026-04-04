# frozen_string_literal: true

class VbeeApiService
  BASE_URL = "https://vbee.vn"

  def initialize(api_credential)
    @app_id = api_credential.app_id
    @token  = api_credential.token
  end

  # GET voices list
  # Returns array of voice hashes or raises VbeeApiError
  def get_voices(voice_ownership: "VBEE", language_code: "vi-VN", code: nil)
    params = {
      voiceOwnership: voice_ownership,
      languageCode:   language_code
    }
    params[:code] = code if code.present?

    response = connection.get("/api/public/v1/voices", params)
    parsed   = parse_response!(response)

    parsed.dig("result", "voices") || []
  end

  # POST TTS create audio
  # Returns { audio_link:, voice_code:, request_id: } or raises VbeeApiError
  def create_audio(input_text:, voice_code:, speed_rate: "1.0", callback_url: nil)
    body = {
      app_id:        @app_id,
      response_type: "direct",
      callback_url:  callback_url || "https://localhost:3000/callback",
      input_text:    input_text,
      voice_code:    voice_code,
      audio_type:    "mp3",
      bitrate:       128,
      speed_rate:    speed_rate.to_s
    }

    response = connection.post("/api/v1/tts") do |req|
      req.headers["Content-Type"] = "application/json"
      req.body = body.to_json
    end

    parsed = parse_response!(response)
    result = parsed["result"] || {}

    unless parsed["status"] == 1 && result["status"] == "SUCCESS"
      raise VbeeApiError, "API returned failure: #{result["status"]}"
    end

    {
      audio_link: result["audio_link"],
      voice_code: result["voice_code"],
      request_id: result["request_id"]
    }
  end

  private

  def connection
    @connection ||= Faraday.new(url: BASE_URL) do |f|
      f.request  :json
      f.response :raise_error
      f.adapter  Faraday.default_adapter
    end.tap do |conn|
      conn.headers["app-id"]        = @app_id
      conn.headers["Authorization"] = "Bearer #{@token}"
    end
  end

  def parse_response!(response)
    JSON.parse(response.body)
  rescue JSON::ParserError => e
    raise VbeeApiError, "Invalid JSON response: #{e.message}"
  end
end

class VbeeApiError < StandardError; end
