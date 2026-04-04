class HomeController < ApplicationController
  def index
    @recent_batches = current_user.audio_batches.order(created_at: :desc).limit(5)
    @pending_tasks  = current_user.tasks.where.not(status: "done")
                                       .by_deadline.limit(5)
  end
end
