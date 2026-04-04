class User < ApplicationRecord
  devise :database_authenticatable, :recoverable, :rememberable, :validatable

  has_one  :api_credential, dependent: :destroy
  has_many :favorite_voices, dependent: :destroy
  has_many :audio_batches,   dependent: :destroy
  has_many :audios,          dependent: :destroy
  has_many :tasks,           dependent: :destroy
end
