# This file is auto-generated from the current state of the database. Instead
# of editing this file, please use the migrations feature of Active Record to
# incrementally modify your database, and then regenerate this schema definition.
#
# This file is the source Rails uses to define your schema when running `bin/rails
# db:schema:load`. When creating a new database, `bin/rails db:schema:load` tends to
# be faster and is potentially less error prone than running all of your
# migrations from scratch. Old migrations may fail to apply correctly if those
# migrations use external dependencies or application code.
#
# It's strongly recommended that you check this file into your version control system.

ActiveRecord::Schema[8.1].define(version: 2026_07_10_000001) do
  create_table "active_storage_attachments", force: :cascade do |t|
    t.bigint "blob_id", null: false
    t.datetime "created_at", null: false
    t.string "name", null: false
    t.bigint "record_id", null: false
    t.string "record_type", null: false
    t.index ["blob_id"], name: "index_active_storage_attachments_on_blob_id"
    t.index ["record_type", "record_id", "name", "blob_id"], name: "index_active_storage_attachments_uniqueness", unique: true
  end

  create_table "active_storage_blobs", force: :cascade do |t|
    t.bigint "byte_size", null: false
    t.string "checksum"
    t.string "content_type"
    t.datetime "created_at", null: false
    t.string "filename", null: false
    t.string "key", null: false
    t.text "metadata"
    t.string "service_name", null: false
    t.index ["key"], name: "index_active_storage_blobs_on_key", unique: true
  end

  create_table "active_storage_variant_records", force: :cascade do |t|
    t.bigint "blob_id", null: false
    t.string "variation_digest", null: false
    t.index ["blob_id", "variation_digest"], name: "index_active_storage_variant_records_uniqueness", unique: true
  end

  create_table "api_credentials", force: :cascade do |t|
    t.string "app_id", null: false
    t.datetime "created_at", null: false
    t.text "token"
    t.datetime "updated_at", null: false
    t.integer "user_id", null: false
    t.index ["user_id"], name: "index_api_credentials_on_user_id"
  end

  create_table "audio_batch_items", force: :cascade do |t|
    t.integer "audio_batch_id", null: false
    t.datetime "created_at", null: false
    t.text "error_message"
    t.string "file_url"
    t.text "input_text", null: false
    t.integer "position", null: false
    t.string "request_id"
    t.string "speed_rate", default: "1.0", null: false
    t.string "status", default: "pending", null: false
    t.datetime "updated_at", null: false
    t.string "voice_code", null: false
    t.index ["audio_batch_id", "position"], name: "index_audio_batch_items_on_audio_batch_id_and_position"
    t.index ["audio_batch_id"], name: "index_audio_batch_items_on_audio_batch_id"
    t.index ["status"], name: "index_audio_batch_items_on_status"
  end

  create_table "audio_batches", force: :cascade do |t|
    t.datetime "created_at", null: false
    t.integer "done_items", default: 0, null: false
    t.string "merged_url"
    t.string "speed_rate", default: "1.0", null: false
    t.string "status", default: "pending", null: false
    t.integer "total_items", default: 0, null: false
    t.datetime "updated_at", null: false
    t.integer "user_id", null: false
    t.string "voice_code", null: false
    t.index ["status"], name: "index_audio_batches_on_status"
    t.index ["user_id"], name: "index_audio_batches_on_user_id"
  end

  create_table "audio_split_segments", force: :cascade do |t|
    t.integer "audio_split_id", null: false
    t.datetime "created_at", null: false
    t.decimal "end_seconds", precision: 12, scale: 3
    t.text "error_message"
    t.integer "position", null: false
    t.text "prompt_text", null: false
    t.decimal "start_seconds", precision: 12, scale: 3
    t.string "status", default: "pending", null: false
    t.datetime "updated_at", null: false
    t.index ["audio_split_id", "position"], name: "index_audio_split_segments_on_audio_split_id_and_position", unique: true
    t.index ["audio_split_id"], name: "index_audio_split_segments_on_audio_split_id"
    t.index ["status"], name: "index_audio_split_segments_on_status"
  end

  create_table "audio_splits", force: :cascade do |t|
    t.datetime "created_at", null: false
    t.integer "done_items", default: 0, null: false
    t.text "error_message"
    t.json "prompt_lines", null: false
    t.string "status", default: "pending", null: false
    t.integer "total_items", default: 0, null: false
    t.datetime "updated_at", null: false
    t.integer "user_id", null: false
    t.index ["status"], name: "index_audio_splits_on_status"
    t.index ["user_id"], name: "index_audio_splits_on_user_id"
  end

  create_table "audios", force: :cascade do |t|
    t.integer "audio_batch_id", null: false
    t.datetime "created_at", null: false
    t.string "file_url", null: false
    t.text "input_text", null: false
    t.integer "position", default: 0, null: false
    t.string "request_id"
    t.string "speed_rate", default: "1.0", null: false
    t.datetime "updated_at", null: false
    t.integer "user_id", null: false
    t.string "voice_code", null: false
    t.index ["audio_batch_id"], name: "index_audios_on_audio_batch_id"
    t.index ["created_at"], name: "index_audios_on_created_at"
    t.index ["user_id"], name: "index_audios_on_user_id"
  end

  create_table "favorite_voices", force: :cascade do |t|
    t.datetime "created_at", null: false
    t.string "language_code", default: "vi-VN", null: false
    t.text "note"
    t.datetime "updated_at", null: false
    t.integer "user_id", null: false
    t.string "voice_code", null: false
    t.string "voice_ownership", default: "VBEE", null: false
    t.index ["user_id", "voice_code"], name: "index_favorite_voices_on_user_id_and_voice_code", unique: true
    t.index ["user_id"], name: "index_favorite_voices_on_user_id"
  end

  create_table "languages", force: :cascade do |t|
    t.string "code", null: false
    t.datetime "created_at", null: false
    t.string "label", null: false
    t.datetime "updated_at", null: false
    t.index ["code"], name: "index_languages_on_code", unique: true
  end

  create_table "source_video_histories", force: :cascade do |t|
    t.datetime "copied_at", null: false
    t.datetime "created_at", null: false
    t.string "keyword"
    t.string "match_type"
    t.string "output_filename"
    t.integer "score"
    t.string "source_filename", null: false
    t.string "source_folder_name"
    t.datetime "updated_at", null: false
    t.integer "user_id", null: false
    t.index ["user_id", "copied_at"], name: "index_source_video_histories_on_user_id_and_copied_at"
    t.index ["user_id"], name: "index_source_video_histories_on_user_id"
  end

  create_table "tasks", force: :cascade do |t|
    t.datetime "created_at", null: false
    t.datetime "deadline"
    t.text "description"
    t.string "status", default: "todo", null: false
    t.string "title", null: false
    t.datetime "updated_at", null: false
    t.integer "user_id", null: false
    t.index ["deadline"], name: "index_tasks_on_deadline"
    t.index ["status"], name: "index_tasks_on_status"
    t.index ["user_id"], name: "index_tasks_on_user_id"
  end

  create_table "users", force: :cascade do |t|
    t.datetime "created_at", null: false
    t.string "email", default: "", null: false
    t.string "encrypted_password", default: "", null: false
    t.datetime "remember_created_at"
    t.datetime "reset_password_sent_at"
    t.string "reset_password_token"
    t.datetime "updated_at", null: false
    t.index ["email"], name: "index_users_on_email", unique: true
    t.index ["reset_password_token"], name: "index_users_on_reset_password_token", unique: true
  end

  create_table "voice_ownerships", force: :cascade do |t|
    t.string "code", null: false
    t.datetime "created_at", null: false
    t.string "label", null: false
    t.datetime "updated_at", null: false
    t.index ["code"], name: "index_voice_ownerships_on_code", unique: true
  end

  add_foreign_key "active_storage_attachments", "active_storage_blobs", column: "blob_id"
  add_foreign_key "active_storage_variant_records", "active_storage_blobs", column: "blob_id"
  add_foreign_key "api_credentials", "users"
  add_foreign_key "audio_batch_items", "audio_batches"
  add_foreign_key "audio_batches", "users"
  add_foreign_key "audio_split_segments", "audio_splits"
  add_foreign_key "audio_splits", "users"
  add_foreign_key "audios", "audio_batches"
  add_foreign_key "audios", "users"
  add_foreign_key "favorite_voices", "users"
  add_foreign_key "source_video_histories", "users"
  add_foreign_key "tasks", "users"
end
