class AudioBatchItem < ApplicationRecord
  belongs_to :audio_batch

  STATUSES = %w[pending processing success failed].freeze

  validates :input_text, presence: true
  validates :voice_code, presence: true
  validates :position,   presence: true
  validates :status, inclusion: { in: STATUSES }

  def pending?    = status == "pending"
  def processing? = status == "processing"
  def success?    = status == "success"
  def failed?     = status == "failed"
end
