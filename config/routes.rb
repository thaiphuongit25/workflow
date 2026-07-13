Rails.application.routes.draw do
  devise_for :users, controllers: {
    sessions: "users/sessions"
  }

  authenticated :user do
    root to: "home#index", as: :authenticated_root
  end

  root to: redirect("/users/sign_in")

  # Audio module
  resources :audios, only: %i[index] do
    collection do
      get :voices
    end
  end

  resources :audio_batches, only: %i[create show] do
    member do
      post :retry_item
      post :merge
    end
  end

  resources :audio_splits, only: %i[new create show] do
    member do
      get :outputs
    end
  end

  resource :prompt_formatter, only: :show
  resource :source_video, only: :show
  resource :source_video_clip, only: :create
  resource :source_audio_clip, only: :create
  resource :source_audio, only: :show
  resource :split_video, only: %i[show create]
  resource :tool_format_audio, only: :show
  resource :ghep_video, only: :show
  resource :rename_source, only: :show
  resources :history_videos, only: %i[index create destroy]

  resources :favorite_voices, only: %i[create destroy]

  # API credential (single per user)
  resource :api_credential, only: %i[show edit update]

  # Todo module
  resources :tasks

  # Health check
  get "up" => "rails/health#show", as: :rails_health_check
end
