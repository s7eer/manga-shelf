/**
 * AniList's hundred most popular running works on 24 December 2026: their number at MangaUpdates, and the magazine they
 * come out in, set by hand. MangaUpdates also lists magazines a work has left, and does not say which one counts.
 * "seldom" = not in every issue, by far: its magazine's day says nothing about it. Data only.
 */

export type KnownWork = readonly [updates: number, magazine: string, seldom?: 'seldom']

/** By AniList's number. */
export const KNOWN_WORKS: Readonly<Record<number, KnownWork>> = {
  30002: [51239621230, 'younganimal', 'seldom'], // Berserk
  30013: [55099564912, 'wsj'], // One Piece
  74347: [30535847369, 'tonari'], // One-Punch Man
  108556: [67814124606, 'jumpplus'], // SPY x FAMILY
  119257: [50369844984, 'naver'], // Omniscient Reader
  106130: [42866050067, 'wsm'], // Blue Lock
  132029: [64884662872, 'jumpplus'], // Dandadan
  98263: [26643241978, 'morningtwo'], // Witch Hat Atelier
  140475: [31409091299, 'magapoke'], // The Fragrant Flower Blooms With Dignity
  46765: [4324727424, 'youngjump'], // Kingdom
  107237: [11255037735, 'afternoon'], // Blue Period
  169355: [60441951323, 'wsj'], // Kagurabachi
  98842: [49143922736, 'gfantasy'], // Toilet-Bound Hanako-kun
  128067: [17122182327, 'kakaopage'], // SSS-Class Revival Hunter
  144946: [25659772773, 'wsm'], // Gachiakuta
  87395: [65672018770, 'goodafternoon'], // Grand Blue Dreaming
  107098: [67808789330, 'zenonplus'], // Record of Ragnarok
  101233: [21920652313, 'kurage'], // The Way of the Househusband
  30104: [23606352927, 'daioh', 'seldom'], // Yotsuba&!
  86399: [270105846, 'sirius'], // That Time I Got Reincarnated as a Slime
  99943: [21192936031, 'wsm'], // Rent-A-Girlfriend
  86551: [22899415114, 'gamma'], // Made in Abyss
  106064: [24893347544, 'jumpplus'], // Chained Soldier
  149544: [28792959847, 'twitter'], // The Guy She Was Interested In Wasn't a Guy at All
  137280: [66833512843, 'naver'], // I’m the Max-Level Newbie
  126693: [13486396165, 'tonari'], // Choujin X
  30657: [24661607542, 'youngjump', 'seldom'], // Real
  120980: [114563652, 'naver'], // Nano Machine
  106929: [10076623491, 'naver'], // Eleceed
  159441: [59049915845, 'kakaopage'], // Pick Me Up
  106758: [66280584264, 'compace'], // The Eminence in Shadow
  99022: [15124812002, 'biggangan'], // The Apothecary Diaries
  85564: [50070478101, 'flapper'], // Mushoku Tensei: Jobless Reincarnation
  86848: [1837085795, 'naver'], // Lookism
  123573: [28433049110, 'kakaopage'], // Lout of Count’s Family
  144957: [39426575272, 'naver'], // The World After the Fall
  147149: [73648673800, 'biggangan'], // Smoking Behind the Supermarket with You
  149332: [74095324437, 'kakaopage'], // The Swordmaster's Son
  105097: [8707663977, 'apanta'], // Mieruko-chan
  109957: [34373027975, 'kakaopage'], // Second Life Ranker
  150378: [48504478226, 'jumpsq'], // Gokurakugai
  159930: [32357730076, 'kakaopage'], // The Infinite Mage
  117460: [20429731215, 'kakaopage'], // Overgeared
  136220: [3796218942, 'naver'], // Doom Breaker
  30024: [64519011883, 'jumpsqrise'], // D.Gray-man
  43492: [4415562067, 'jumpsq'], // Blue Exorcist
  101177: [37088343287, 'sunday'], // Fly Me to the Moon
  143056: [43236637606, 'kakaopage'], // The Return of the Disaster-Class Hero
  114416: [23862878832, 'youngjump'], // The 100 Girlfriends Who Really, Really, Really, Really, Really Love You
  118424: [17066552636, 'kakaopage'], // The Archmage Returns After 4000 Years
  99324: [59033416183, 'champion'], // Welcome to Demon School! Iruma-kun
  33866: [20867452709, 'gfantasy'], // Black Butler
  85734: [323597984, 'china'], // Tamen De Gushi
  105011: [27408632789, 'youngace'], // More Than a Married Couple, but Not Lovers.
  114605: [55302214008, 'kakaopage'], // Latna Saga: Survival of a Sword King
  111189: [22765007599, 'dessert'], // A Sign of Affection
  135325: [43476221806, 'naver'], // The Lazy Lord Masters the Sword
  130511: [66042781119, 'kakaopage'], // The Player Who Can't Level Up
  86568: [68520397079, 'joker'], // The Case Study of Vanitas
  170400: [27558584427, 'naver'], // The Stellar Swordmaster
  85442: [48323372619, 'flapper'], // The Rising of the Shield Hero
  150440: [60867454335, 'jumpplus'], // RuriDragon
  179445: [47955563021, 'kakaopage'], // Solo Leveling: Ragnarok
  172619: [41254648118, 'naver'], // The Extra’s Academy Survival Guide
  31224: [63298688127, 'younganimal', 'seldom'], // March Comes in Like a Lion
  113501: [42840107841, 'youngaceup'], // Please Go Home, Miss Akutsu!
  153284: [25084267078, 'kakaopage'], // After Ten Millennia in Hell
  109285: [4563152379, 'afternoon'], // Skip and Loafer
  125636: [67956501448, 'kakaopage'], // The Max Level Hero Strikes Back!
  86707: [44487524676, 'china'], // Tales of Demons and Gods
  152128: [29556692510, 'kakaopage'], // The Novel's Extra
  180752: [69937991585, 'wsj'], // Ichi the Witch
  87321: [74074058344, 'biggangan'], // Goblin Slayer
  167649: [40767254486, 'naver'], // The Academy's Genius Swordsman
  41514: [20839856266, 'aokishi'], // A Bride's Story
  104660: [36965395479, 'sundaygx'], // Zom 100: Bucket List of the Dead
  86952: [27148870074, 'youngaceup'], // So I'm a Spider, So What?
  138072: [39475021878, 'ultrajump'], // JoJo no Kimyou na Bouken: The JOJOLands
  101315: [26606684515, 'youngking'], // Anjo the Mischievous Gal
  138222: [38141085546, 'kakaopage'], // Level Up with the Gods
  107987: [23257487636, 'yurihime'], // Whisper Me a Love Song
  137304: [16611247248, 'naver'], // Return of the Mad Demon
  85435: [18438102409, 'growl'], // The Ancient Magus' Bride
  116353: [3668846298, 'china'], // The Devil Butler
  107559: [49528226580, 'joker'], // Please Put Them On, Takamine-san
  182066: [74631868688, 'naver'], // The Regressed Mercenary Has a Plan
  130870: [14166418753, 'kakaopage'], // The Frozen Player Returns
  105263: [42106686683, 'gessan'], // Dai Dark
  101942: [45702686526, 'afternoon'], // Heavenly Delusion
  130429: [59678448845, 'kakaopage'], // I Shall Master this Family!
  117324: [75579530443, 'china'], // Nan Hao Shang Feng
  103156: [29950971423, 'kakaopage'], // The Skeleton Soldier Failed to Defend the Dungeon
  134369: [57710374159, 'wsm'], // Medaka Kuroiwa is Impervious to My Charms
  85850: [50189847461, 'china'], // 19 Tian
  120385: [76874161220, 'kakaopage'], // Log-in Murim
  59211: [25063880907, 'ganganonline'], // Monthly Girls' Nozaki-kun
  141007: [17058241528, 'kakaopage'], // How to Use a Returner
  104494: [19455438921, 'china'], // Martial Peak
  175262: [5895054205, 'naver'], // The Reborn Young Lord is an Assassin
  144866: [65857628482, 'wsj'] // Akane-banashi
}
