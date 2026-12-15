"""Photo-like Indian shelf-label generator with ground truth.
Usage: python3 gen.py OUTDIR SEED COUNT
"""
import json, math, os, random, sys
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont

G = '/usr/share/fonts/truetype/google-fonts/'
FONTS = {
    'anton': G + 'ofl/anton/Anton-Regular.ttf',
    'archivo': G + 'ofl/archivoblack/ArchivoBlack-Regular.ttf',
    'poppinsB': G + 'Poppins-Bold.ttf', 'poppins': G + 'Poppins-Medium.ttf',
    'inter': '/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf',
    'dejavuB': '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    'serifC': '/usr/share/fonts/truetype/dejavu/DejaVuSerifCondensed-Bold.ttf',
    'roboto': G + 'ofl/roboto/Roboto[wdth,wght].ttf',
    'free': '/usr/share/fonts/truetype/freefont/FreeSans.ttf',
    'freeB': '/usr/share/fonts/truetype/freefont/FreeSansBold.ttf',
}
HI_NAMES = [('टाटा नमक', '1 किलो', 28), ('आशीर्वाद आटा', '5 किलो', 290), ('पारले-जी बिस्किट', '800 ग्राम', 90), ('अमूल बटर', '500 ग्राम', 285),
    ('डेटॉल लिक्विड', '500 मिली', 210), ('फॉर्च्यून सूरजमुखी तेल', '1 लीटर', 165), ('तूर दाल', '1 किलो', 199), ('चीनी', '1 किलो', 52),
    ('बासमती चावल', '5 किलो', 560), ('हल्दीराम भुजिया', '400 ग्राम', 110), ('सर्फ एक्सेल लिक्विड', '2 लीटर', 499), ('लाल मिर्च पाउडर', '200 ग्राम', 86)]
MR_NAMES = [('टाटा मीठ', '1 किलो', 28), ('आशीर्वाद पीठ', '5 किलो', 290), ('पार्ले-जी बिस्किटे', '800 ग्रॅम', 90), ('अमूल लोणी', '500 ग्रॅम', 285),
    ('शेंगदाणा तेल', '1 लिटर', 190), ('तूरडाळ', '1 किलो', 199), ('साखर', '1 किलो', 52), ('पोहे', '500 ग्रॅम', 45),
    ('बासमती तांदूळ', '5 किलो', 560), ('लाल तिखट', '200 ग्रॅम', 86), ('साबुदाणा', '500 ग्रॅम', 70), ('गूळ', '1 किलो', 80)]
DEV = str.maketrans('0123456789', '०१२३४५६७८९')
PRODUCTS = [
    ('Tata Salt', '1 kg', 28), ('Aashirvaad Atta', '5 kg', 290), ('Fortune Sunflower Oil', '1 L', 165), ('Saffola Gold Oil', '1 L', 210),
    ('Maggi 2-Minute Noodles', '70 g', 14), ('Parle-G Biscuits', '800 g', 90), ('Britannia Good Day', '200 g', 40), ('Amul Butter', '500 g', 285),
    ('Red Label Tea', '500 g', 315), ('Bru Instant Coffee', '200 g', 420), ('Dettol Liquid', '500 ml', 210), ('Lizol Floor Cleaner', '975 ml', 229),
    ('Vim Dishwash Gel', '750 ml', 175), ('Surf Excel Easy Wash', '1 kg', 140), ('Ariel Matic Liquid', '2 L', 499), ('Colgate MaxFresh', '150 g', 110),
    ('Dove Cream Beauty Bar', '3 x 100 g', 195), ('Lifebuoy Hand Wash', '750 ml', 99), ('Head & Shoulders Shampoo', '340 ml', 365), ('Nivea Body Lotion', '400 ml', 399),
    ('Daawat Rozana Basmati Rice', '5 kg', 560), ('Tata Sampann Toor Dal', '1 kg', 199), ('Kissan Mixed Fruit Jam', '700 g', 225), ('Haldiram Bhujia', '400 g', 110),
    ('Kurkure Masala Munch', '90 g', 20), ('Real Fruit Juice Mixed', '1 L', 120), ('Horlicks Classic Malt', '500 g', 265), ('Bournvita Health Drink', '1 kg', 450),
    ('Prestige Omega Fry Pan', '24 cm', 1299), ('Milton Thermosteel Flask', '1 L', 1065), ('Pigeon Pressure Cooker', '3 L', 1490), ('Bajaj Immersion Heater', '1500 W', 890),
    ('Philips LED Bulb', '9 W', 120), ('Sealing Clip Bag', '12 Pcs', 66), ('Soft Toy Cute Husky Dog', '', 349), ('Classmate Notebook', '6 Pcs', 330),
    ('Pampers Pants Medium', '76 Pcs', 1399), ('Whisper Ultra Clean XL', '30 Pads', 375), ('Harpic Toilet Cleaner', '1 L', 215), ('Godrej No.1 Soap', '4 x 100 g', 120),
    ('MDH Garam Masala', '100 g', 92), ('Everest Kitchen King', '100 g', 86), ('Nescafe Classic', '100 g', 345), ('Cadbury Dairy Milk Silk', '150 g', 175),
    ('Lays Magic Masala', '52 g', 20), ('Patanjali Cow Ghee', '1 L', 650), ('Mother Dairy Paneer', '200 g', 95), ('Good Knight Gold Flash Refill', '45 ml', 89),
]
HINDI = ['पैराशूट खोबरेल तेल', 'सर्फ एक्सेल लिक्विड', 'टाटा नमक', 'आशीर्वाद आटा', 'साबुन', 'चाय पत्ती', 'बिस्कुट', 'तेल']


def F(name, size):
    path = FONTS[name] if os.path.exists(FONTS[name]) else next(p for p in (FONTS['freeB'], FONTS['dejavuB']) if os.path.exists(p))  # font not installed here
    f = ImageFont.truetype(path, int(size), layout_engine=ImageFont.Layout.RAQM)
    if name == 'roboto':
        try: f.set_variation_by_axes([75, 800])
        except Exception: pass
    return f


def r5(x):  # round prices like real labels
    return int(max(5, round(x)))


def money(v, rng, style=None):
    style = style or rng.choice(['₹ {}', '₹{}', 'Rs. {}', '₹ {}/-', 'Rs {}/-', '₹ {}.00'])
    return style.format(v if isinstance(v, int) or v != int(v) else int(v))


def nm(p, rng):
    n, sz, _ = p
    return (n + (' ' + sz if sz and rng.random() < 0.85 else '')).strip()


# ---------- layouts: list of rows; row = list of (text, font, size, align, color, squeeze) ----------
def layout(rng, fmt, p):
    n, sz, base = p
    mrp = r5(base * rng.uniform(0.9, 1.15))
    name = nm(p, rng)
    T = {'name': name, 'mrp': mrp, 'offer': '0'}
    big = rng.choice(['anton', 'serifC', 'inter', 'roboto', 'dejavuB'])
    body = rng.choice(['serifC', 'poppinsB', 'dejavuB', 'roboto', 'inter'])
    red = (200, 30, 30); blk = (20, 20, 20)
    hcol = rng.choice([blk, blk, red])
    rows = []
    if fmt == 'dmart_off':
        off = max(1, r5(mrp * rng.uniform(0.05, 0.35))); price = mrp - off
        rows = [[(f'₹{off}', big, 150, 'c', hcol, rng.uniform(.6, 1)), ('Off', body, 46, 'c', hcol, 1)]]
        if rng.random() < .6: rows.append([(rng.choice(HINDI) + (' (' + sz + ')' if sz else ''), 'free', 34, 'c', blk, 1)])
        rows += [[(name, body, 40, 'c', blk, .85)], [(f'MRP {money(mrp, rng, "₹ {}")}', body, 40, 'l', blk, .85), (f'DMart Price {money(price, rng, "₹ {}")}', body, 40, 'r', blk, .85)]]
        T['price'] = price
    elif fmt == 'dmart_only':
        price = r5(mrp * rng.uniform(.55, .95))
        rows = [[(f'₹{price}', big, 160, 'c', hcol, rng.uniform(.6, 1)), ('Only', body, 40, 'c', blk, 1)],
                [(name, body, 40, 'c', blk, .85)], [(f'MRP {money(mrp, rng, "₹ {}/-")}', body, 44, 'c', blk, .9)]]
        if rng.random() < .7: rows.append([('(Final Price On The Product)', body, 22, 'c', blk, 1)])
        T['price'] = price
    elif fmt == 'off_no_store_price':
        off = r5(mrp * rng.uniform(.1, .4)); price = mrp - off
        rows = [[(f'₹{off}', big, 150, 'c', hcol, rng.uniform(.6, 1)), ('Off', body, 46, 'c', hcol, 1)], [(name, body, 40, 'c', blk, .85)], [(f'MRP {money(mrp, rng)}', body, 42, 'c', blk, .9)]]
        T['price'] = price
    elif fmt == 'bogo':
        x, y = rng.choice([(1, 1), (1, 1), (2, 1), (3, 1)])
        rows = [[(f'BUY {x}', big, 110, 'c', hcol, .8)], [(f'GET {y}', big, 110, 'c', hcol, .8), ('FREE', body, 40, 'c', hcol, 1)],
                [(name, body, 36, 'c', blk, .8)], [(f'MRP {money(mrp, rng, "₹ {}/-")}', body, 54, 'l', blk, 1)]]
        T['price'] = mrp; T['offer'] = f'{x}:{y}'
    elif fmt == 'strip_save':  # two-column shelf strip
        price = r5(mrp * rng.uniform(.6, .95))
        sav = mrp - price
        rows = [[(name, body, 34, 'l', blk, .85), (f'₹{price}', big, 120, 'r', red, .8)],
                [(f'MRP {money(mrp, rng, "₹ {}.00")}', body, 30, 'l', (90, 90, 90), 1)],
                [(rng.choice([f'You Save ₹{sav}', f'Save ₹ {sav}', f'{round(100*sav/mrp)}% OFF']), 'poppinsB', 34, 'l', red, 1)]]
        T['price'] = price
    elif fmt == 'pct_badge':
        pct = rng.choice([10, 15, 20, 25, 30, 40, 50]); price = round(mrp * (1 - pct / 100), 2)
        if price == int(price): price = int(price)
        rows = [[(rng.choice([f'FLAT {pct}% OFF', f'{pct}% OFF', f'Upto {pct}% Off']), big, 110, 'c', red, .85)], [(name, body, 40, 'c', blk, .85)], [(f'MRP {money(mrp, rng)}', body, 40, 'c', blk, .9)]]
        if 'Upto' in rows[0][0][0]:
            price = None  # "upto" doesn't give a price
        T['price'] = price
    elif fmt == 'our_price':
        price = r5(mrp * rng.uniform(.7, .95)); grams = rng.choice([100, 250, 500, 1000])
        rows = [[(name, body, 40, 'l', blk, .85)], [(f'M.R.P. Rs. {mrp}.00', body, 32, 'l', blk, 1)],
                [(rng.choice(['Our Price', 'Special Price', 'Offer Price', 'Deal Price', 'Best Price']) + f' ₹ {price}', 'poppinsB', 60, 'l', red, .9)],
                [(f'Save Rs. {mrp - price}', body, 30, 'l', blk, 1), (f'₹ {round(price/grams, 2)}/g', body, 24, 'r', blk, 1)]]
        T['price'] = price
    elif fmt == 'multibuy':
        k = rng.choice([2, 3]); tot = r5(mrp * k * rng.uniform(.7, .9))
        rows = [[(rng.choice([f'Any {k} for ₹{tot}', f'{k} for ₹ {tot}', f'Pick {k} @ ₹{tot}']), big, 110, 'c', red, .85)], [(name, body, 38, 'c', blk, .85)], [(f'MRP ₹ {mrp} each', body, 36, 'c', blk, .9)]]
        T['price'] = round(tot / k, 2)
    elif fmt == 'name_bottom':
        price = r5(mrp * rng.uniform(.6, .95)) + rng.choice([0, 0, .5])
        rows = [[(f'₹ {price:.2f}' if price != int(price) else f'₹ {int(price)}', big, 150, 'c', hcol, .8)], [(f'MRP ₹ {mrp}.00', body, 34, 'c', blk, 1)]]
        words = name.split(); cut = max(1, len(words) // 2) if len(name) > 18 else len(words)
        rows += [[(' '.join(words[:cut]), body, 44, 'c', blk, .85)]] + ([[(' '.join(words[cut:]), body, 44, 'c', blk, .85)]] if words[cut:] else [])
        T['price'] = price
    elif fmt == 'side_by_side':
        price = r5(mrp * rng.uniform(.7, .95))
        rows = [[(name, body, 42, 'c', blk, .85)], [(f'MRP {mrp}', body, 44, 'l', blk, .9), (f'Our Price {price}', body, 52, 'r', red, .9)]]
        T['price'] = price
    elif fmt == 'sticker':
        price = r5(mrp * rng.uniform(.7, .95))
        rows = [[('SELLING PRICE', 'dejavuB', 30, 'c', blk, 1)], [(f'₹ {price}.00', 'dejavuB', 70, 'c', blk, 1)], [('(Inclusive of all Taxes)', 'dejavuB', 20, 'c', blk, 1)]]
        T.update({'price': price, 'mrp': None, 'name': ''})
    elif fmt == 'combo':
        p2 = rng.choice(PRODUCTS); mrp2 = r5(p2[2]); tm = mrp + mrp2; price = r5(tm * rng.uniform(.7, .9))
        rows = [[('COMBO OFFER', big, 90, 'c', red, .85)], [(f'{n} + {p2[0]}', body, 34, 'c', blk, .8)], [(f'MRP ₹ {tm}', body, 38, 'l', blk, 1), (f'Combo Price ₹ {price}', 'poppinsB', 44, 'r', red, .9)]]
        T.update({'price': price, 'mrp': tm, 'name': f'{n} + {p2[0]}'})
    elif fmt == 'kirana':  # plain small card, everything same size
        price = r5(mrp * rng.uniform(.85, 1.0))
        rows = [[(name, body, 40, 'l', blk, .9)], [(f'MRP: Rs.{mrp}/-', body, 40, 'l', blk, .9)], [(f'Rate: Rs.{price}/-', body, 40, 'l', blk, .9)]]
        T['price'] = price
    elif fmt == 'price_top_save_pct':
        price = r5(mrp * rng.uniform(.6, .9)); pct = round(100 * (mrp - price) / mrp)
        rows = [[(f'{pct}% OFF', 'poppinsB', 44, 'l', red, 1), (f'₹{price}', big, 130, 'r', blk, .8)], [(name, body, 38, 'l', blk, .85)], [(f'M.R.P. ₹{mrp}', body, 32, 'l', blk, 1)]]
        T['price'] = price
    elif fmt in ('hi_off', 'mr_off', 'hi_only', 'mr_only', 'hi_bogo', 'mr_bogo', 'hi_our', 'mr_our', 'mr_sticker', 'hi_multi', 'bi_off'):
        lang = 'mr' if fmt.startswith('mr') else 'hi'
        hn, hs, hb = rng.choice(MR_NAMES if lang == 'mr' else HI_NAMES)
        mrp = r5(hb * rng.uniform(.9, 1.15)); dn = f'{hn} {hs}'
        dg = (lambda v: str(v).translate(DEV)) if rng.random() < .3 else (lambda v: str(v))
        T = {'name': dn, 'mrp': mrp, 'offer': '0'}
        MRPW = rng.choice(['एमआरपी', 'एम.आर.पी.', 'MRP'])
        dv = 'freeB'
        if fmt in ('hi_off', 'mr_off', 'bi_off'):
            off = max(1, r5(mrp * rng.uniform(.05, .35))); price = mrp - off
            offw = 'सूट' if lang == 'mr' else rng.choice(['की छूट', 'छूट'])
            store = 'डीमार्ट किंमत' if lang == 'mr' else 'डीमार्ट मूल्य'
            rows = [[(f'₹{off}', big, 150, 'c', hcol, rng.uniform(.6, 1)), (offw, dv, 46, 'c', hcol, 1)], [(dn, dv, 42, 'c', blk, 1)]]
            if fmt == 'bi_off':
                rows.append([(name, body, 40, 'c', blk, .85)]); T['name'] = name; store = 'DMart Price'
            rows.append([(f'{MRPW} ₹{dg(mrp)}', dv, 40, 'l', blk, 1), (f'{store} ₹{dg(price)}', dv, 40, 'r', blk, 1)])
            T['price'] = price
        elif fmt in ('hi_only', 'mr_only'):
            price = r5(mrp * rng.uniform(.55, .95))
            rows = [[(f'₹{price}', big, 160, 'c', hcol, rng.uniform(.6, 1)), ('फक्त' if lang == 'mr' else rng.choice(['केवल', 'सिर्फ']), dv, 44, 'c', blk, 1)],
                    [(dn, dv, 42, 'c', blk, 1)], [(f'{MRPW} ₹ {dg(mrp)}/-', dv, 44, 'c', blk, 1)]]
            T['price'] = price
        elif fmt in ('hi_bogo', 'mr_bogo'):
            x, y = rng.choice([(1, 1), (1, 1), (2, 1)])
            txt = (f'{x} वर {y} मोफत' if lang == 'mr' else rng.choice([f'{x} पर {y} मुफ्त', f'{x} के साथ {y} फ्री', f'खरीदें {x} पाएं {y}']))
            rows = [[(dg(txt) if rng.random() < .4 else txt, dv, 90, 'c', hcol, 1)], [(dn, dv, 40, 'c', blk, 1)], [(f'{MRPW} ₹ {dg(mrp)}/-', dv, 50, 'l', blk, 1)]]
            T['price'] = mrp; T['offer'] = f'{x}:{y}'
        elif fmt in ('hi_our', 'mr_our'):
            price = r5(mrp * rng.uniform(.7, .95))
            ow = 'आमची किंमत' if lang == 'mr' else rng.choice(['हमारा मूल्य', 'हमारी कीमत', 'विशेष मूल्य'])
            rows = [[(dn, dv, 42, 'l', blk, 1)], [(f'{MRPW} ₹ {dg(mrp)}', dv, 34, 'l', blk, 1)], [(f'{ow} ₹ {dg(price)}', dv, 60, 'l', red, 1)], [(f'बचत ₹ {dg(mrp - price)}', dv, 32, 'l', blk, 1)]]
            T['price'] = price
        elif fmt == 'mr_sticker':
            price = r5(mrp * rng.uniform(.7, .95))
            rows = [[('विक्री किंमत', dv, 34, 'c', blk, 1)], [(f'₹ {price}.00', 'dejavuB', 70, 'c', blk, 1)], [('(सर्व करांसहित)', dv, 22, 'c', blk, 1)]]
            T.update({'price': price, 'mrp': None, 'name': ''})
        elif fmt == 'hi_multi':
            k = rng.choice([2, 3]); tot = r5(mrp * k * rng.uniform(.7, .9))
            rows = [[(f'कोई भी {k} ₹{tot} में', dv, 80, 'c', red, 1)], [(dn, dv, 40, 'c', blk, 1)], [(f'{MRPW} ₹ {mrp} प्रति नग', dv, 36, 'c', blk, 1)]]
            T['price'] = round(tot / k, 2)
    return rows, T


DEVA_FMTS = ['hi_off', 'mr_off', 'hi_only', 'mr_only', 'hi_bogo', 'mr_bogo', 'hi_our', 'mr_our', 'mr_sticker', 'hi_multi', 'bi_off']
FMTS = ['dmart_off', 'dmart_only', 'off_no_store_price', 'bogo', 'strip_save', 'pct_badge', 'our_price', 'multibuy', 'name_bottom', 'side_by_side', 'sticker', 'combo', 'kirana', 'price_top_save_pct']


def text_img(text, fontname, size, color, squeeze):
    f = F(fontname, size)
    l, t, r, b = f.getbbox(text)
    w, h = r - l + 4, b - t + 4
    im = Image.new('RGBA', (max(1, w), max(1, h)), (0, 0, 0, 0))
    ImageDraw.Draw(im).text((2 - l, 2 - t), text, font=f, fill=color + (255,))
    if squeeze < 0.99: im = im.resize((max(1, int(w * squeeze)), h), Image.LANCZOS)
    return im


def render(rows, rng):
    W = 620
    bgc = rng.choice([(255, 255, 255), (252, 250, 240), (255, 246, 200), (255, 255, 255)])
    pieces = []
    y = 24
    for row in rows:
        ims = [(text_img(t, f, s * rng.uniform(.9, 1.1), c, q), a) for t, f, s, a, c, q in row]
        rh = max(i.height for i, _ in ims)
        # big number + small suffix on one line ("₹279" + "Only")
        if len(ims) == 2 and ims[0][1] == 'c' and ims[1][1] == 'c':
            tw = ims[0][0].width + ims[1][0].width + 10
            x = (W - tw) // 2
            pieces.append((ims[0][0], x, y)); pieces.append((ims[1][0], x + ims[0][0].width + 10, y + rh - ims[1][0].height))
        else:
            for im, a in ims:
                if im.width > W - 30: im = im.resize((W - 30, int(im.height * (W - 30) / im.width)), Image.LANCZOS)
                x = 15 if a == 'l' else (W - im.width - 15 if a == 'r' else (W - im.width) // 2)
                yy = y if a != 'r' or len(ims) == 1 else y + (rh - im.height) // 2
                pieces.append((im, x, yy))
        y += rh + int(rng.uniform(8, 22))
    H = y + 16
    card = Image.new('RGB', (W, H), bgc)
    d = ImageDraw.Draw(card)
    if rng.random() < .6: d.rectangle([6, 6, W - 7, H - 7], outline=(30, 30, 30), width=rng.choice([2, 3, 5]))
    for im, x, yy in pieces: card.paste(im, (x, yy), im)
    return card


def augment(card, rng):
    a = np.array(card)[:, :, ::-1].copy()
    h, w = a.shape[:2]
    pad = int(w * .12)
    shelf = np.full((h + 2 * pad, w + 2 * pad, 3), rng.choice([(40, 40, 40), (90, 110, 120), (200, 200, 200), (60, 90, 160)]), np.uint8)
    noise = (np.random.default_rng(rng.randint(0, 1 << 30)).normal(0, 18, shelf.shape)).astype(np.int16)
    shelf = np.clip(shelf.astype(np.int16) + noise, 0, 255).astype(np.uint8)
    shelf[pad:pad + h, pad:pad + w] = a
    H, W = shelf.shape[:2]
    # perspective / rotation
    j = lambda: rng.uniform(-.05, .05) * W
    src = np.float32([[0, 0], [W, 0], [W, H], [0, H]])
    dst = np.float32([[j(), j()], [W + j(), j()], [W + j(), H + j()], [j(), H + j()]])
    M = cv2.getPerspectiveTransform(src, dst)
    out = cv2.warpPerspective(shelf, M, (W, H), borderMode=cv2.BORDER_REPLICATE)
    ang = rng.uniform(-5, 5)
    R = cv2.getRotationMatrix2D((W / 2, H / 2), ang, 1)
    out = cv2.warpAffine(out, R, (W, H), borderMode=cv2.BORDER_REPLICATE)
    # glare blob (plastic sleeve)
    if rng.random() < .45:
        gl = np.zeros((H, W), np.float32)
        cv2.ellipse(gl, (int(rng.uniform(.2, .8) * W), int(rng.uniform(.2, .8) * H)), (int(W * rng.uniform(.15, .45)), int(H * rng.uniform(.05, .2))), rng.uniform(0, 180), 0, 360, 1, -1)
        gl = cv2.GaussianBlur(gl, (0, 0), W * .05) * rng.uniform(.35, .8)
        out = np.clip(out.astype(np.float32) + gl[:, :, None] * 255, 0, 255).astype(np.uint8)
    # lighting, blur, scale, jpeg
    out = cv2.convertScaleAbs(out, alpha=rng.uniform(.7, 1.15), beta=rng.uniform(-30, 20))
    if rng.random() < .7: out = cv2.GaussianBlur(out, (0, 0), rng.uniform(.4, 1.6))
    s = rng.uniform(.55, 1.2)
    out = cv2.resize(out, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    ok, enc = cv2.imencode('.jpg', out, [cv2.IMWRITE_JPEG_QUALITY, rng.randint(45, 90)])
    return cv2.imdecode(enc, 1)


if __name__ == '__main__':
    out, seed, n = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
    if len(sys.argv) > 4 and sys.argv[4] == 'deva': FMTS = DEVA_FMTS
    os.makedirs(out, exist_ok=True)
    rng = random.Random(seed)
    truth = {}
    for i in range(n):
        fmt = FMTS[i % len(FMTS)]
        p = rng.choice(PRODUCTS)
        rows, T = layout(rng, fmt, p)
        img = augment(render(rows, rng), rng)
        fn = f'{i:03d}_{fmt}.jpg'
        cv2.imwrite(os.path.join(out, fn), img)
        T['fmt'] = fmt
        truth[fn] = T
    json.dump(truth, open(os.path.join(out, 'truth.json'), 'w'), ensure_ascii=False, indent=0)
    print('wrote', n)
