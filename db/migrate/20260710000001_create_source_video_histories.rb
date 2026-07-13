class CreateSourceVideoHistories < ActiveRecord::Migration[8.1]
  def change
    create_table :source_video_histories do |t|
      t.references :user, null: false, foreign_key: true
      t.string :source_filename, null: false
      t.string :source_folder_name
      t.string :output_filename
      t.string :keyword
      t.string :match_type
      t.integer :score
      t.datetime :copied_at, null: false

      t.timestamps
    end

    add_index :source_video_histories, [ :user_id, :copied_at ]
  end
end
