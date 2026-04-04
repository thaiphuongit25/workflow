class CreateApiCredentials < ActiveRecord::Migration[8.1]
  def change
    create_table :api_credentials do |t|
      t.references :user, null: false, foreign_key: true
      t.string :app_id, null: false
      t.text :token  # stored encrypted via Rails 8 Active Record Encryption
      t.timestamps
    end
  end
end
