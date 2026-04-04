class FavoriteVoicesController < ApplicationController
  def create
    @favorite = current_user.favorite_voices.build(favorite_voice_params)

    if @favorite.save
      respond_to do |format|
        format.html { redirect_to audios_path, notice: "Đã lưu giọng yêu thích" }
        format.turbo_stream do
          render turbo_stream: [
            turbo_stream.remove("favorite_modal"),
            turbo_stream.prepend(
              "favorite_voices_list",
              partial: "favorite_voices/favorite_voice",
              locals:  { fav: @favorite }
            )
          ]
        end
      end
    else
      respond_to do |format|
        format.html { redirect_to audios_path, alert: @favorite.errors.full_messages.to_sentence }
        format.turbo_stream do
          render turbo_stream: turbo_stream.replace(
            "favorite_modal",
            partial: "favorite_voices/modal",
            locals:  { favorite: @favorite }
          )
        end
      end
    end
  end

  def destroy
    @favorite = current_user.favorite_voices.find(params[:id])
    @favorite.destroy!
    respond_to do |format|
      format.html { redirect_to audios_path, notice: "Đã xóa giọng yêu thích" }
      format.turbo_stream do
        render turbo_stream: turbo_stream.remove("favorite_voice_#{@favorite.id}")
      end
    end
  end

  private

  def favorite_voice_params
    params.require(:favorite_voice).permit(:voice_code, :language_code, :voice_ownership, :note)
  end
end
