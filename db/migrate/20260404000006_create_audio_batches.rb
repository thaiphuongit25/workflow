class CreateAudioBatches < ActiveRecord::Migration[8.1]
  def change
    create_table :audio_batches do |t|
      t.references :user, null: false, foreign_key: true
      t.string  :voice_code,   null: false
      t.string  :speed_rate,   null: false, default: "1.0"
      t.string  :status,       null: false, default: "pending"
      t.integer :total_items,  null: false, default: 0
      t.integer :done_items,   null: false, default: 0
      t.string  :merged_url
      t.timestamps
    end

    add_index :audio_batches, :status
  end
end
