class FavoriteVoice < ApplicationRecord
  belongs_to :user

  validates :voice_code,      presence: true
  validates :language_code,   presence: true
  validates :voice_ownership, presence: true
  validates :voice_code, uniqueness: { scope: :user_id, message: "đã được lưu vào yêu thích" }
end
