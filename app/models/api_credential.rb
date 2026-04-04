class ApiCredential < ApplicationRecord
  belongs_to :user

  validates :app_id, presence: true

  def token_present?
    token.present?
  end
end
