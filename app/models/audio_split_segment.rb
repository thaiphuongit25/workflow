class AudioSplitSegment < ApplicationRecord
  STATUSES = %w[pending processing completed failed].freeze

  belongs_to :audio_split
  has_one_attached :audio_file

  validates :position, presence: true
  validates :prompt_text, presence: true
  validates :status, inclusion: { in: STATUSES }
end
