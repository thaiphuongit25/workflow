class Audio < ApplicationRecord
  belongs_to :user
  belongs_to :audio_batch

  validates :input_text, presence: true
  validates :voice_code, presence: true
  validates :file_url,   presence: true

  default_scope { order(created_at: :desc) }

  def filename
    "#{position}.mp3"
  end
end
