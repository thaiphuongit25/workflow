class CreateVoiceOwnerships < ActiveRecord::Migration[8.1]
  def change
    create_table :voice_ownerships do |t|
      t.string :label, null: false
      t.string :code,  null: false
      t.timestamps
    end

    add_index :voice_ownerships, :code, unique: true
  end
end
