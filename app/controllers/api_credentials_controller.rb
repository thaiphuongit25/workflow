class ApiCredentialsController < ApplicationController
  def show
    @credential = current_user.api_credential || current_user.build_api_credential
  end

  def edit
    @credential = current_user.api_credential || current_user.build_api_credential
  end

  def update
    @credential = current_user.api_credential || current_user.build_api_credential

    if @credential.update(credential_params)
      redirect_to api_credential_path, notice: "Đã lưu API credentials"
    else
      render :edit, status: :unprocessable_entity
    end
  end

  private

  def credential_params
    params.require(:api_credential).permit(:app_id, :token)
  end
end
