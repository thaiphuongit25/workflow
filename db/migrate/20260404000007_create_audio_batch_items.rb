class CreateAudioBatchItems < ActiveRecord::Migration[8.1]
  def change
    create_table :audio_batch_items do |t|
      t.references :audio_batch, null: false, foreign_key: true
      t.integer :position,    null: false
      t.text    :input_text,  null: false
      t.string  :voice_code,  null: false
      t.string  :speed_rate,  null: false, default: "1.0"
      t.string  :file_url
      t.string  :status,      null: false, default: "pending"
      t.string  :request_id
      t.text    :error_message
      t.timestamps
    end

    add_index :audio_batch_items, [ :audio_batch_id, :position ]
    add_index :audio_batch_items, :status
  end
end
