-- ============================================================================
-- Seed Data for AURUM TABLE (Configurable Placeholder Brand)
-- ============================================================================

INSERT INTO public.roles (code, display_name, description, permissions) VALUES
  ('owner', 'Owner', 'Full system governance, settings, staff, tax, reports, refunds', '{"all": true}'::jsonb),
  ('manager', 'Manager', 'Menu, tables, QR management, voids, discounts, reports', '{"menu": true, "tables": true, "orders": true, "billing": true, "reports": true}'::jsonb),
  ('cashier', 'Cashier / POS', 'Consolidated billing, counter & online payments, receipts, session closure', '{"billing": true, "payments": true, "receipts": true, "tables": true}'::jsonb),
  ('kitchen', 'Kitchen Staff', 'Kitchen Display System status transitions only (no financial settings)', '{"kds": true}'::jsonb),
  ('waiter', 'Waiter / Steward', 'Assigned tables, order placement, serving status, bill requests', '{"tables": true, "orders": true, "serve": true, "request_bill": true}'::jsonb)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.restaurant_settings (
  singleton_key, brand_name, is_placeholder_brand, tagline,
  address, phone, email, tax_registration_label, tax_registration_number,
  currency_code, currency_symbol, tax_enabled, tax_name, tax_rate_bps,
  tax_inclusive, service_charge_bps, invoice_prefix, invoice_footer, receipt_format
) VALUES (
  TRUE,
  'AURUM TABLE',
  TRUE,
  'Contemporary Fine Dining (Configurable Brand Placeholder)',
  '',
  '',
  '',
  '',
  '',
  'INR',
  '₹',
  FALSE,
  'Tax',
  0,
  FALSE,
  0,
  'INV',
  'Thank you for dining with us. Please configure restaurant and tax details in Settings.',
  '80mm'
)
ON CONFLICT (singleton_key) DO NOTHING;

-- Kitchen Stations
INSERT INTO public.kitchen_stations (id, code, name, sort_order) VALUES
  ('11111111-1111-4111-8111-111111111101', 'starters', 'Starters & Tandoor', 1),
  ('11111111-1111-4111-8111-111111111102', 'mains', 'Main Course Kitchen', 2),
  ('11111111-1111-4111-8111-111111111103', 'beverages', 'Bar & Craft Beverages', 3),
  ('11111111-1111-4111-8111-111111111104', 'desserts', 'Patisserie & Desserts', 4)
ON CONFLICT (code) DO NOTHING;

-- Categories
INSERT INTO public.categories (id, slug, sort_order, is_active) VALUES
  ('22222222-2222-4222-8222-222222222201', 'appetizers', 1, TRUE),
  ('22222222-2222-4222-8222-222222222202', 'mains', 2, TRUE),
  ('22222222-2222-4222-8222-222222222203', 'biryani-rice', 3, TRUE),
  ('22222222-2222-4222-8222-222222222204', 'craft-beverages', 4, TRUE),
  ('22222222-2222-4222-8222-222222222205', 'desserts', 5, TRUE)
ON CONFLICT (slug) DO NOTHING;

-- Category Translations (EN / TE / HI)
INSERT INTO public.menu_translations (entity_type, entity_id, language_code, title, description, translation_status) VALUES
  ('category', '22222222-2222-4222-8222-222222222201', 'en', 'Artisanal Starters', 'Small plates, chargrilled skewers, and delicate bites', 'approved'),
  ('category', '22222222-2222-4222-8222-222222222201', 'te', 'ప్రారంభ వంటకాలు', 'బొగ్గులపై కాల్చిన ప్రత్యేక స్నాక్స్ మరియు స్టార్టర్లు', 'approved'),
  ('category', '22222222-2222-4222-8222-222222222201', 'hi', 'शाही स्टार्टर्स', 'तंदूर और चारकोल ग्रिल से विशेष छोटे व्यंजन', 'approved'),

  ('category', '22222222-2222-4222-8222-222222222202', 'en', 'Signature Mains', 'Slow-simmered gravies and regional classics', 'approved'),
  ('category', '22222222-2222-4222-8222-222222222202', 'te', 'ప్రధాన వంటకాలు', 'నెమ్మదిగా ఉడికించిన కూరలు మరియు ప్రత్యేక వంటకాలు', 'approved'),
  ('category', '22222222-2222-4222-8222-222222222202', 'hi', 'मुख्य व्यंजन', 'धीमी आंच पर पकी रिच ग्रेवी और सिग्नेचर करी', 'approved'),

  ('category', '22222222-2222-4222-8222-222222222203', 'en', 'Dum Biryani & Breads', 'Saffron-infused aged basmati & hand-rolled breads', 'approved'),
  ('category', '22222222-2222-4222-8222-222222222203', 'te', 'దమ్ బిర్యానీ & రోటీలు', 'కుంకుమపువ్వు బాస్మతి బిర్యానీ మరియు నాన్లు', 'approved'),
  ('category', '22222222-2222-4222-8222-222222222203', 'hi', 'दम बिरयानी और ब्रेड्स', 'केसरिया बासमती दम बिरयानी और तंदूरी रोटी', 'approved'),

  ('category', '22222222-2222-4222-8222-222222222204', 'en', 'Botanical Beverages', 'Zero-proof elixirs, cold brews, and spice infusions', 'approved'),
  ('category', '22222222-2222-4222-8222-222222222204', 'te', 'ప్రత్యేక పానీయాలు', 'తాజా మూలికలు మరియు పండ్ల రసాలతో చేసిన పానీయాలు', 'approved'),
  ('category', '22222222-2222-4222-8222-222222222204', 'hi', 'क्राफ्ट पेय पदार्थ', 'ताज़ा फलों और मसालों से बने सिग्नेचर पेय', 'approved'),

  ('category', '22222222-2222-4222-8222-222222222205', 'en', 'Patisserie & Mithai', 'Handcrafted desserts infused with gold leaf and saffron', 'approved'),
  ('category', '22222222-2222-4222-8222-222222222205', 'te', 'మిఠాయిలు & డెజర్ట్లు', 'కుంకుమపువ్వు మరియు పిస్తాతో చేసిన ప్రత్యేక స్వీట్లు', 'approved'),
  ('category', '22222222-2222-4222-8222-222222222205', 'hi', 'शाही डेज़र्ट्स', 'केसर और मेवों से सजे हस्तनिर्मित डेज़र्ट्स', 'approved')
ON CONFLICT (entity_type, entity_id, language_code) DO NOTHING;

-- Menu Items (Prices in integer paise)
INSERT INTO public.menu_items (id, category_id, kitchen_station_id, sku, price_paise, dietary_type, allergens, ingredients, spice_level, prep_time_minutes, is_available, is_popular, sort_order) VALUES
  ('33333333-3333-4333-8333-333333333301', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111101', 'STR-01', 48500, 'veg', ARRAY['Dairy', 'Nuts'], ARRAY['Cottage Cheese', 'Truffle Oil', 'Cardamom', 'Cashew Cream'], 'mild', 14, TRUE, TRUE, 1),
  ('33333333-3333-4333-8333-333333333302', '22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111101', 'STR-02', 64500, 'non_veg', ARRAY['Dairy'], ARRAY['Free-Range Chicken', 'Saffron', 'Charcoal Smoke', 'Yogurt'], 'medium', 18, TRUE, TRUE, 2),
  ('33333333-3333-4333-8333-333333333303', '22222222-2222-4222-8222-222222222202', '11111111-1111-4111-8111-111111111102', 'MAN-01', 59500, 'veg', ARRAY['Dairy'], ARRAY['Black Lentils', 'Cultured Butter', 'Heirloom Tomato', 'Fenugreek'], 'mild', 20, TRUE, TRUE, 1),
  ('33333333-3333-4333-8333-333333333304', '22222222-2222-4222-8222-222222222202', '11111111-1111-4111-8111-111111111102', 'MAN-02', 79500, 'non_veg', ARRAY['Nuts'], ARRAY['Lamb Shank', 'Kashmiri Chili', 'Whole Spices', 'Ghee'], 'spicy', 25, TRUE, FALSE, 2),
  ('33333333-3333-4333-8333-333333333305', '22222222-2222-4222-8222-222222222203', '11111111-1111-4111-8111-111111111102', 'BIR-01', 74500, 'non_veg', ARRAY['Dairy', 'Nuts'], ARRAY['Aged Basmati', 'Saffron', 'Mint', 'Caramelized Shallots'], 'medium', 22, TRUE, TRUE, 1),
  ('33333333-3333-4333-8333-333333333306', '22222222-2222-4222-8222-222222222204', '11111111-1111-4111-8111-111111111103', 'BEV-01', 26500, 'vegan', ARRAY[]::TEXT[], ARRAY['Kokum', 'Rosemary', 'Sparkling Water', 'Black Salt'], 'none', 5, TRUE, TRUE, 1),
  ('33333333-3333-4333-8333-333333333307', '22222222-2222-4222-8222-222222222205', '11111111-1111-4111-8111-111111111104', 'DES-01', 39500, 'veg', ARRAY['Dairy', 'Nuts', 'Gluten'], ARRAY['Saffron Cream', 'Pistachio', 'Brioche', 'Cardamom'], 'none', 10, TRUE, TRUE, 1)
ON CONFLICT (sku) DO NOTHING;

-- Dish Translations
INSERT INTO public.menu_translations (entity_type, entity_id, language_code, title, description, translation_status) VALUES
  ('menu_item', '33333333-3333-4333-8333-333333333301', 'en', 'Truffle Malai Paneer Tikka', 'Velvety cottage cheese marinated in green cardamom, cashew cream, and white truffle oil, charred in clay oven.', 'approved'),
  ('menu_item', '33333333-3333-4333-8333-333333333301', 'te', 'ట్రఫుల్ మలై పనీర్ టిక్కా', 'ఏలకులు, జీడిపప్పు క్రీమ్ మరియు ట్రఫుల్ ఆయిల్‌తో తందూర్‌లో కాల్చిన మృదువైన పనీర్.', 'approved'),
  ('menu_item', '33333333-3333-4333-8333-333333333301', 'hi', 'ट्रफल मलाई पनीर टिक्का', 'हरी इलायची, काजू क्रीम और व्हाइट ट्रफल ऑयल में मैरीनेट किया तंदूरी पनीर।', 'approved'),

  ('menu_item', '33333333-3333-4333-8333-333333333302', 'en', 'Smoked Saffron Murgh Kebab', 'Charcoal-grilled chicken morsels finished with Kashmiri saffron glaze and charred lime.', 'approved'),
  ('menu_item', '33333333-3333-4333-8333-333333333302', 'te', 'స్మోక్డ్ సాఫ్రాన్ ముర్గ్ కబాబ్', 'కుంకుమపువ్వు మరియు బొగ్గుల పొగ రుచితో కాల్చిన మృదువైన చికెన్ కబాబ్.', 'approved'),
  ('menu_item', '33333333-3333-4333-8333-333333333302', 'hi', 'स्मोक्ड केसरिया मुर्ग कबाब', 'कश्मीरी केसर ग्लेज़ और चारकोल स्मोक के साथ ग्रिल्ड चिकन कबाब।', 'approved'),

  ('menu_item', '33333333-3333-4333-8333-333333333303', 'en', '24-Hour Aurum Dal Makhani', 'Overnight slow-simmered black urad lentils enriched with cultured white butter and smoked tomato.', 'approved'),
  ('menu_item', '33333333-3333-4333-8333-333333333303', 'te', '24 గంటల ఆరం దాల్ మఖానీ', 'రాత్రంతా నెమ్మదిగా ఉడికించిన మినప్పప్పు, వెన్న మరియు టమాటా గ్రేవీ.', 'approved'),
  ('menu_item', '33333333-3333-4333-8333-333333333303', 'hi', '24-घंटे औरम दाल मखनी', 'धीमी आंच पर 24 घंटे पकी काली उड़द दाल, मक्खन और स्मोक्ड टमाटर के साथ।', 'approved'),

  ('menu_item', '33333333-3333-4333-8333-333333333304', 'en', 'Slow-Braised Nalli Rogan Josh', 'Tender lamb shank braised in caramelized shallots, Kashmiri red chili, and aromatic fennel.', 'approved'),
  ('menu_item', '33333333-3333-4333-8333-333333333304', 'te', 'నల్లి రోగన్ జోష్', 'కశ్మీరీ మిర్చి మరియు సుగంధ ద్రవ్యాలతో నెమ్మదిగా వండిన మటన్ నల్లి కూర.', 'approved'),
  ('menu_item', '33333333-3333-4333-8333-333333333304', 'hi', 'धीमी आंच नल्ली रोगन जोश', 'कश्मीरी लाल मिर्च और सौंफ के साथ धीमी आंच पर पकी मुलायम लैंब शैंक।', 'approved'),

  ('menu_item', '33333333-3333-4333-8333-333333333305', 'en', 'Awadhi Dum Gosht Biryani', 'Aged basmati steamed under a saffron pastry seal with tender spiced lamb, mint, and rose water.', 'approved'),
  ('menu_item', '33333333-3333-4333-8333-333333333305', 'te', 'అవధీ దమ్ గోష్ట్ బిర్యానీ', 'కుంకుమపువ్వు బాస్మతి బియ్యం మరియు సుగంధ ద్రవ్యాలతో దమ్ చేసిన మటన్ బిర్యానీ.', 'approved'),
  ('menu_item', '33333333-3333-4333-8333-333333333305', 'hi', 'अवधी दम गोश्त बिरयानी', 'केसरिया बासमती चावल और मसालेदार मटन के साथ दम पर पकी शाही बिरयानी।', 'approved'),

  ('menu_item', '33333333-3333-4333-8333-333333333306', 'en', 'Smoked Kokum & Rosemary Fizz', 'Coastal kokum reduction shaken with charred rosemary, black salt, and crisp botanical tonic.', 'approved'),
  ('menu_item', '33333333-3333-4333-8333-333333333306', 'te', 'కోకుమ్ రోజ్‌మేరీ ఫిజ్', 'కోకుమ్ రసం, రోజ్‌మేరీ మరియు నల్ల ఉప్పుతో చేసిన రిఫ్రెషింగ్ పానీయం.', 'approved'),
  ('menu_item', '33333333-3333-4333-8333-333333333306', 'hi', 'स्मोक्ड कोकम रोज़मेरी फिज़', 'तटीय कोकम, रोज़मेरी और काला नमक के साथ ताज़गी भरा स्पार्कलिंग पेय।', 'approved'),

  ('menu_item', '33333333-3333-4333-8333-333333333307', 'en', 'Saffron Pistachio Shahi Tukda', 'Crisp caramelized brioche steeped in reduced saffron rabri and roasted Iranian pistachios.', 'approved'),
  ('menu_item', '33333333-3333-4333-8333-333333333307', 'te', 'కుంకుమపువ్వు పిస్తా షాహీ తుక్డా', 'కుంకుమపువ్వు రబ్డీ మరియు వేయించిన పిస్తాతో చేసిన ప్రత్యేక డెజర్ట్.', 'approved'),
  ('menu_item', '33333333-3333-4333-8333-333333333307', 'hi', 'केसर पिस्ता शाही टुकड़ा', 'केसरिया रबड़ी और भुने पिस्ता से सजी कुरकुरी कैरेमलाइज्ड ब्रियोश।', 'approved')
ON CONFLICT (entity_type, entity_id, language_code) DO NOTHING;

-- Menu Add-ons
INSERT INTO public.menu_addons (id, menu_item_id, price_paise, is_available, sort_order) VALUES
  ('44444444-4444-4444-8444-444444444401', '33333333-3333-4333-8333-333333333301', 9500, TRUE, 1),
  ('44444444-4444-4444-8444-444444444402', '33333333-3333-4333-8333-333333333303', 8500, TRUE, 1),
  ('44444444-4444-4444-8444-444444444403', '33333333-3333-4333-8333-333333333305', 11000, TRUE, 1)
ON CONFLICT DO NOTHING;

INSERT INTO public.menu_translations (entity_type, entity_id, language_code, title, description, translation_status) VALUES
  ('addon', '44444444-4444-4444-8444-444444444401', 'en', 'Extra White Truffle Drizzle', '', 'approved'),
  ('addon', '44444444-4444-4444-8444-444444444401', 'te', 'అదనపు ట్రఫుల్ ఆయిల్', '', 'approved'),
  ('addon', '44444444-4444-4444-8444-444444444401', 'hi', 'एक्स्ट्रा व्हाइट ट्रफल ऑयल', '', 'approved'),

  ('addon', '44444444-4444-4444-8444-444444444402', 'en', 'Garlic Butter Naan Pairing', '', 'approved'),
  ('addon', '44444444-4444-4444-8444-444444444402', 'te', 'గార్లిక్ బటర్ నాన్', '', 'approved'),
  ('addon', '44444444-4444-4444-8444-444444444402', 'hi', 'गार्लिक बटर नान पेयरिंग', '', 'approved'),

  ('addon', '44444444-4444-4444-8444-444444444403', 'en', 'Burhani Raita & Mirchi Salan', '', 'approved'),
  ('addon', '44444444-4444-4444-8444-444444444403', 'te', 'బుర్హానీ రైతా & మిర్చీ సాలన్', '', 'approved'),
  ('addon', '44444444-4444-4444-8444-444444444403', 'hi', 'बुरहानी रायता और मिर्ची सालन', '', 'approved')
ON CONFLICT (entity_type, entity_id, language_code) DO NOTHING;

-- Curated High-Resolution Photography URLs (Unsplash culinary photography; owner can replace with Supabase Storage uploads)
INSERT INTO public.menu_item_images (menu_item_id, public_url, alt_text, is_primary, sort_order) VALUES
  ('33333333-3333-4333-8333-333333333301', 'https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?auto=format&fit=crop&w=900&q=80', 'Truffle Malai Paneer Tikka plated on dark stoneware', TRUE, 0),
  ('33333333-3333-4333-8333-333333333302', 'https://images.unsplash.com/photo-1599487488170-d11ec9c172f0?auto=format&fit=crop&w=900&q=80', 'Smoked Saffron Murgh Kebab skewers', TRUE, 0),
  ('33333333-3333-4333-8333-333333333303', 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?auto=format&fit=crop&w=900&q=80', 'Slow-simmered Dal Makhani with cream swirl', TRUE, 0),
  ('33333333-3333-4333-8333-333333333304', 'https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=900&q=80', 'Slow-Braised Nalli Rogan Josh', TRUE, 0),
  ('33333333-3333-4333-8333-333333333305', 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=900&q=80', 'Awadhi Dum Gosht Biryani garnished with saffron and herbs', TRUE, 0),
  ('33333333-3333-4333-8333-333333333306', 'https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=900&q=80', 'Smoked Kokum and Rosemary Fizz cocktail glass', TRUE, 0),
  ('33333333-3333-4333-8333-333333333307', 'https://images.unsplash.com/photo-1551024601-bec78aea704b?auto=format&fit=crop&w=900&q=80', 'Saffron Pistachio Shahi Tukda dessert', TRUE, 0)
ON CONFLICT DO NOTHING;

-- Dining Tables
INSERT INTO public.dining_tables (id, table_code, display_name, section, capacity, is_active, occupancy_status) VALUES
  ('55555555-5555-4555-8555-555555555501', 'T-01', 'Table 01 · Window', 'Main Salon', 2, TRUE, 'available'),
  ('55555555-5555-4555-8555-555555555502', 'T-02', 'Table 02 · Atrium', 'Main Salon', 4, TRUE, 'available'),
  ('55555555-5555-4555-8555-555555555503', 'T-03', 'Table 03 · Chef Counter', 'Main Salon', 4, TRUE, 'available'),
  ('55555555-5555-4555-8555-555555555504', 'T-04', 'Table 04 · Velvet Alcove', 'Private Dining', 6, TRUE, 'available'),
  ('55555555-5555-4555-8555-555555555505', 'T-05', 'Table 05 · Terrace', 'Garden Veranda', 4, TRUE, 'available')
ON CONFLICT (table_code) DO NOTHING;
