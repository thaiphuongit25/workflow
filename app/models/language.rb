class Language < ApplicationRecord
  validates :label, presence: true
  validates :code,  presence: true, uniqueness: true
end
