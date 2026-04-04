class CreateFavoriteVoices < ActiveRecord::Migration[8.1]
  def change
    create_table :favorite_voices do |t|
      t.references :user, null: false, foreign_key: true
      t.string :voice_code,       null: false
      t.string :language_code,    null: false, default: "vi-VN"
      t.string :voice_ownership,  null: false, default: "VBEE"
      t.text   :note
      t.timestamps
    end

    add_index :favorite_voices, [ :user_id, :voice_code ], unique: true
  end
end
