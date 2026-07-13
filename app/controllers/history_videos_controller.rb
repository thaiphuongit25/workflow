class HistoryVideosController < ApplicationController
  def index
    respond_to do |format|
      format.html
      format.json do
        render json: current_user.source_video_histories.order(copied_at: :desc).map { |history| serialize(history) }
      end
    end
  end

  def create
    history = current_user.source_video_histories.create!(history_params.merge(copied_at: Time.current))
    render json: serialize(history), status: :created
  rescue ActiveRecord::RecordInvalid => e
    render json: { error: e.record.errors.full_messages.to_sentence }, status: :unprocessable_entity
  end

  def destroy
    current_user.source_video_histories.find(params[:id]).destroy!
    head :no_content
  end

  private

  def history_params
    params.require(:history_video).permit(
      :source_filename,
      :source_folder_name,
      :output_filename,
      :keyword,
      :match_type,
      :score
    )
  end

  def serialize(history)
    {
      id: history.id,
      source_filename: history.source_filename,
      source_folder_name: history.source_folder_name,
      output_filename: history.output_filename,
      keyword: history.keyword,
      match_type: history.match_type,
      score: history.score,
      copied_at: history.copied_at&.iso8601
    }
  end
end
