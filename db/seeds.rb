# frozen_string_literal: true

# ============================================================
# 1. Default User
# ============================================================
User.find_or_create_by!(email: "admin@example.com") do |u|
  u.password = "123456"
  u.password_confirmation = "123456"
end
puts "Seeded user: admin@example.com / 123456"

# ============================================================
# 2. Languages
# ============================================================
[
  { label: "Việt Nam",     code: "vi-VN" },
  { label: "English (US)", code: "en-US" }
].each do |attrs|
  Language.find_or_create_by!(code: attrs[:code]) do |l|
    l.label = attrs[:label]
  end
end
puts "Seeded #{Language.count} languages"

# ============================================================
# 3. Voice Ownerships
# ============================================================
[
  { label: "Giọng VBB",       code: "VBEE"      },
  { label: "Giọng cộng đồng", code: "COMMUNITY" },
  { label: "Giọng cá nhân",   code: "PERSONAL"  }
].each do |attrs|
  VoiceOwnership.find_or_create_by!(code: attrs[:code]) do |v|
    v.label = attrs[:label]
  end
end
puts "Seeded #{VoiceOwnership.count} voice ownerships"
