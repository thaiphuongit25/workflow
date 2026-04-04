Rails.application.config.to_prepare do
  key_base = Rails.application.secret_key_base

  ActiveRecord::Encryption.configure do |config|
    config.primary_key         = key_base[0, 32]
    config.deterministic_key   = key_base[32, 32]
    config.key_derivation_salt = key_base[64, 32]
  end
end
