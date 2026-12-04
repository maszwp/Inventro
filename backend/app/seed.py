"""Sample data for development and the class demo (all names are invented)."""
import sqlite3

from werkzeug.security import generate_password_hash

USERS = [
    ("Store Administrator", "admin@store.test", "0532 000 00 01", "Levent, Istanbul", "Admin12345", "admin"),
    ("Order Staff", "staff@store.test", "0532 000 00 02", "Levent, Istanbul", "Staff12345", "staff"),
    ("Demo Customer", "customer@store.test", "0532 000 00 03", "Sisli, Istanbul", "Customer123", "customer"),
]

CATEGORIES = [
    ("Phone Cases", "Silicone, leather and rugged cases"),
    ("Screen Protectors", "Tempered glass and privacy films"),
    ("Chargers & Cables", "Wall chargers, car chargers and cables"),
    ("Power Banks", "Portable batteries"),
    ("Headphones & Earbuds", "Wired and wireless audio"),
    ("Holders & Mounts", "Car holders, stands and grips"),
]

# sku, name, category, price (TRY), compatible models, stock, threshold, description
PRODUCTS = [
    ("CASE-IP15-CLR", "Clear Silicone Case", "Phone Cases", 249.90, "iPhone 15", 42, 8, "Slim transparent case with raised edges."),
    ("CASE-IP15-LTH", "Leather Wallet Case", "Phone Cases", 449.90, "iPhone 15, iPhone 15 Pro", 12, 5, "Flip cover with two card slots."),
    ("CASE-S24-RUG", "Rugged Armor Case", "Phone Cases", 379.90, "Samsung Galaxy S24", 4, 5, "Shock-absorbing dual-layer case."),
    ("CASE-RN13-MAT", "Matte Soft Case", "Phone Cases", 189.90, "Redmi Note 13", 25, 6, "Matte finish, fingerprint resistant."),
    ("SP-IP15-GLS", "Tempered Glass Screen Protector", "Screen Protectors", 149.90, "iPhone 15", 60, 10, "9H hardness, easy installation frame."),
    ("SP-S24-PRV", "Privacy Screen Protector", "Screen Protectors", 229.90, "Samsung Galaxy S24", 3, 5, "Anti-spy viewing angle film."),
    ("SP-UNI-CAM", "Camera Lens Protector", "Screen Protectors", 119.90, "iPhone 15 Pro, iPhone 15 Pro Max", 0, 5, "Protects the rear camera lenses."),
    ("CH-20W-USBC", "20W USB-C Fast Charger", "Chargers & Cables", 399.90, "iPhone, Android (USB-C PD)", 30, 8, "Power Delivery wall charger."),
    ("CH-65W-GAN", "65W GaN Dual-Port Charger", "Chargers & Cables", 899.90, "Phones, tablets, laptops", 9, 5, "Compact GaN charger with USB-C and USB-A."),
    ("CB-C2C-1M", "USB-C to USB-C Cable 1 m", "Chargers & Cables", 129.90, "USB-C devices", 80, 15, "Braided cable, 60W."),
    ("CB-C2L-1M", "USB-C to Lightning Cable 1 m", "Chargers & Cables", 199.90, "iPhone 14 and earlier", 14, 10, "MFi certified cable."),
    ("CH-CAR-30W", "30W Car Charger", "Chargers & Cables", 279.90, "USB-C and USB-A devices", 18, 5, "Dual-port fast car charger."),
    ("PB-10K-SLM", "10,000 mAh Slim Power Bank", "Power Banks", 649.90, "All phones", 22, 6, "Slim power bank with USB-C input/output."),
    ("PB-20K-PD", "20,000 mAh PD Power Bank", "Power Banks", 999.90, "All phones, tablets", 2, 4, "22.5W fast charging, LED display."),
    ("PB-MAG-5K", "Magnetic Power Bank 5,000 mAh", "Power Banks", 749.90, "iPhone 12 to 15", 7, 5, "Magnetic wireless power bank."),
    ("HP-TWS-BLK", "Wireless Earbuds", "Headphones & Earbuds", 899.90, "Bluetooth 5.3 devices", 16, 5, "True wireless earbuds with charging case."),
    ("HP-WRD-USBC", "USB-C Wired Earphones", "Headphones & Earbuds", 219.90, "USB-C phones", 35, 8, "In-ear earphones with microphone."),
    ("HD-CAR-VENT", "Car Vent Phone Holder", "Holders & Mounts", 199.90, "Phones 4.7\" to 6.9\"", 27, 6, "One-hand mounting on the air vent."),
    ("HD-DESK-ALU", "Aluminium Desk Stand", "Holders & Mounts", 329.90, "Phones and small tablets", 11, 5, "Adjustable angle desk stand."),
    ("HD-RING-GRP", "Ring Grip Holder", "Holders & Mounts", 89.90, "All phones", 5, 5, "360 degree rotating ring grip."),
]

SUPPLIERS = [
    ("Bosphorus Tech Supply", "Mert Kaya", "orders@bosphorus-tech.example", "0212 555 01 01", "Kagithane, Istanbul"),
    ("Marmara Cable Co.", "Elif Demir", "sales@marmara-cable.example", "0216 555 02 02", "Umraniye, Istanbul"),
    ("Anatolia Case Wholesale", "Can Yildiz", "info@anatolia-case.example", "0312 555 03 03", "Ostim, Ankara"),
]


def seed(db_path):
    conn = sqlite3.connect(db_path)
    conn.execute("PRAGMA foreign_keys = ON")
    if conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]:
        conn.close()
        return "Database already has data - nothing inserted."
    with conn:
        for name, email, phone, address, password, role in USERS:
            conn.execute(
                "INSERT INTO users (full_name, email, phone, address, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)",
                (name, email, phone, address, generate_password_hash(password), role),
            )
        admin_id = conn.execute("SELECT id FROM users WHERE role = 'admin'").fetchone()[0]
        cat_ids = {}
        for name, desc in CATEGORIES:
            cat_ids[name] = conn.execute("INSERT INTO categories (name, description) VALUES (?, ?)", (name, desc)).lastrowid
        for sku, name, cat, price, models, stock, threshold, desc in PRODUCTS:
            pid = conn.execute(
                "INSERT INTO products (sku, name, description, category_id, price, compatible_models, stock_qty, low_stock_threshold) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (sku, name, desc, cat_ids[cat], price, models, stock, threshold),
            ).lastrowid
            if stock:
                conn.execute(
                    "INSERT INTO stock_movements (product_id, change_qty, old_qty, new_qty, reason, note, user_id) "
                    "VALUES (?, ?, 0, ?, 'adjustment', 'Initial stock', ?)",
                    (pid, stock, stock, admin_id),
                )
        for row in SUPPLIERS:
            conn.execute(
                "INSERT INTO suppliers (company_name, contact_person, email, phone, address) VALUES (?, ?, ?, ?, ?)", row
            )
    conn.close()
    return f"Inserted {len(USERS)} users, {len(CATEGORIES)} categories, {len(PRODUCTS)} products, {len(SUPPLIERS)} suppliers."
