class AudioBatch < ApplicationRecord
  belongs_to :user
  has_many :audio_batch_items, -> { order(:position) }, dependent: :destroy
  has_many :audios, dependent: :destroy

  validates :voice_code, presence: true
  validates :speed_rate, presence: true

  STATUSES = %w[pending processing success failed].freeze

  validates :status, inclusion: { in: STATUSES }

  def pending?   = status == "pending"
  def processing? = status == "processing"
  def success?   = status == "success"
  def failed?    = status == "failed"

  def progress_percent
    return 0 if total_items.zero?
    (done_items.to_f / total_items * 100).round
  end
end
