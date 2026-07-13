class SourceVideoHistory < ApplicationRecord
  belongs_to :user

  validates :source_filename, presence: true
  validates :copied_at, presence: true
end
