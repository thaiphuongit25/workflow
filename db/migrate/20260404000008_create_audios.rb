class CreateAudios < ActiveRecord::Migration[8.1]
  def change
    create_table :audios do |t|
      t.references :user,        null: false, foreign_key: true
      t.references :audio_batch, null: false, foreign_key: true
      t.text    :input_text, null: false
      t.string  :voice_code, null: false
      t.string  :speed_rate, null: false, default: "1.0"
      t.string  :file_url,   null: false
      t.string  :request_id
      t.integer :position,   null: false, default: 0
      t.timestamps
    end

    add_index :audios, :created_at
  end
end
