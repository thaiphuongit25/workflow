class Task < ApplicationRecord
  belongs_to :user

  STATUSES = %w[todo in_progress done].freeze

  validates :title,  presence: true
  validates :status, inclusion: { in: STATUSES }

  scope :by_deadline, -> { order(Arel.sql("deadline IS NULL, deadline ASC")) }

  def overdue?
    deadline.present? && deadline < Time.current && status != "done"
  end

  def near_deadline?
    return false if deadline.blank? || overdue? || status == "done"
    deadline < 2.days.from_now
  end

  def deadline_css_class
    if overdue?
      "danger"
    elsif near_deadline?
      "warning"
    else
      ""
    end
  end
end
