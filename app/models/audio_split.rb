class AudioSplit < ApplicationRecord
  ALLOWED_EXTENSIONS = %w[.mp3 .wav].freeze
  ALLOWED_CONTENT_TYPES = %w[
    audio/mpeg
    audio/mp3
    audio/wav
    audio/wave
    audio/x-wav
    audio/vnd.wave
  ].freeze
  STATUSES = %w[pending processing completed failed].freeze

  belongs_to :user
  has_many :audio_split_segments, -> { order(:position) }, dependent: :destroy
  has_many_attached :source_audios
  has_one_attached :zip_archive

  validates :status, inclusion: { in: STATUSES }
  validates :prompt_lines, presence: true, allow_blank: true
  validates :total_items, numericality: { greater_than_or_equal_to: 0 }
  validate :source_audio_format

  def pending? = status == "pending"
  def processing? = status == "processing"
  def completed? = status == "completed"
  def failed? = status == "failed"

  def progress_percent
    return 0 if total_items.zero?

    (done_items.to_f / total_items * 100).round
  end

  private

  def source_audio_format
    unless source_audios.attached?
      errors.add(:source_audios, "is required")
      return
    end

    source_audios.each do |source_audio|
      extension = File.extname(source_audio.filename.to_s).downcase
      unless ALLOWED_EXTENSIONS.include?(extension)
        errors.add(:source_audios, "#{source_audio.filename} must be an .mp3 or .wav file")
      end

      next if ALLOWED_CONTENT_TYPES.include?(source_audio.content_type.to_s)

      errors.add(:source_audios, "#{source_audio.filename} must have an MP3 or WAV content type")
    end
  end
end
