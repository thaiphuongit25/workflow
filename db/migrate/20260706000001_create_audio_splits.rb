class CreateAudioSplits < ActiveRecord::Migration[8.1]
  def change
    create_table :audio_splits do |t|
      t.references :user, null: false, foreign_key: true
      t.string :status, null: false, default: "pending"
      t.json :prompt_lines, null: false
      t.integer :total_items, null: false, default: 0
      t.integer :done_items, null: false, default: 0
      t.text :error_message
      t.timestamps
    end

    add_index :audio_splits, :status

    create_table :audio_split_segments do |t|
      t.references :audio_split, null: false, foreign_key: true
      t.integer :position, null: false
      t.text :prompt_text, null: false
      t.decimal :start_seconds, precision: 12, scale: 3
      t.decimal :end_seconds, precision: 12, scale: 3
      t.string :status, null: false, default: "pending"
      t.text :error_message
      t.timestamps
    end

    add_index :audio_split_segments, [:audio_split_id, :position], unique: true
    add_index :audio_split_segments, :status
  end
end
