class CreateTasks < ActiveRecord::Migration[8.1]
  def change
    create_table :tasks do |t|
      t.references :user, null: false, foreign_key: true
      t.string   :title,       null: false
      t.text     :description
      t.datetime :deadline
      t.string   :status,      null: false, default: "todo"
      t.timestamps
    end

    add_index :tasks, :status
    add_index :tasks, :deadline
  end
end
