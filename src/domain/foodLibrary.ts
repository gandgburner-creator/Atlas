import type { FoodUnitType } from '../db/schema';

/**
 * The built-in food list. Values are typical label / USDA-style figures:
 * per 100 g for weighed foods, or per item / serving / scoop where that is
 * how the food is eaten. Every one is editable once it is on the phone —
 * labels differ by brand and the label in your hand wins.
 *
 *   category | name | unit (g, unit, scoop) | kcal | protein | carbs | fat | flags
 *
 * flags: w = "weigh, don't guess" (calorie-dense, easy to misjudge).
 */

export const FOOD_CATEGORIES = [
  'protein',
  'dairy & eggs',
  'grains & bread',
  'fruit',
  'vegetables',
  'legumes',
  'nuts & fats',
  'snacks & sweets',
  'drinks',
  'supplements',
  'taiwanese',
  'middle eastern',
  'eating out',
  'sauces',
] as const;
export type FoodCategory = (typeof FOOD_CATEGORIES)[number];

export interface LibFood {
  category: FoodCategory;
  name: string;
  unitType: FoodUnitType;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  weighDontGuess?: boolean;
}

const RAW = `
protein|Chicken breast, raw skinless|g|120|22.5|0|2.6
protein|Chicken breast, cooked|g|165|31|0|3.6
protein|Chicken thigh, raw skinless|g|121|19.7|0|4.1
protein|Chicken thigh, cooked skinless|g|179|24.8|0|8.2
protein|Chicken drumstick, cooked with skin|g|216|27|0|11.2
protein|Rotisserie chicken, meat and skin|g|190|25|0|10
protein|Turkey breast, cooked|g|135|30|0|1
protein|Ground turkey 93%, raw|g|150|19|0|8
protein|Ground beef 80/20, raw|g|254|17|0|20
protein|Ground beef 90/10, raw|g|176|20|0|10
protein|Ground beef 95/5, raw|g|137|21|0|5
protein|Beef sirloin steak, cooked|g|206|29|0|9.5
protein|Beef ribeye steak, cooked|g|291|24|0|21
protein|Beef tenderloin, cooked|g|218|30|0|10
protein|Beef brisket, cooked|g|287|26|0|20
protein|Lamb leg, cooked|g|217|28|0|11
protein|Lamb chop, cooked|g|294|25|0|21
protein|Pork tenderloin, cooked|g|143|26|0|3.5
protein|Pork belly, cooked|g|518|9|0|53|w
protein|Pork chop, cooked|g|231|26|0|14
protein|Bacon, cooked|g|541|37|1.4|42|w
protein|Ham, sliced|g|145|21|1.5|6
protein|Salmon, raw|g|208|20|0|13
protein|Salmon, cooked|g|206|22|0|12
protein|Tuna, canned in water|g|116|26|0|1
protein|Tuna, canned in oil, drained|g|198|29|0|8
protein|Tuna steak, raw|g|109|24|0|0.5
protein|Cod, cooked|g|105|23|0|0.9
protein|Tilapia, cooked|g|128|26|0|2.7
protein|Shrimp, cooked|g|99|24|0.2|0.3
protein|Sardines, canned in oil|g|208|25|0|11
protein|Mackerel, cooked|g|262|24|0|18
protein|Squid, raw|g|92|16|3|1.4
protein|Tofu, firm|g|144|17|3|9
protein|Tofu, silken|g|55|5|2|3
protein|Tempeh|g|192|20|8|11
protein|Seitan|g|370|75|14|1.9
protein|Beef jerky|g|410|33|11|26
protein|Deli turkey slices|g|104|17|4|2
protein|Chicken sausage|unit|140|14|3|8
protein|Pork sausage|unit|200|9|1|18
protein|Beef burger patty, cooked (113 g)|unit|290|25|0|21
dairy & eggs|Large egg|unit|72|6.3|0.4|4.8
dairy & eggs|Egg white|unit|17|3.6|0.2|0.1
dairy & eggs|Liquid egg whites|g|52|11|0.7|0.2
dairy & eggs|Full cream milk|g|61|3.2|4.8|3.3
dairy & eggs|Semi-skimmed milk (2%)|g|50|3.3|4.8|2
dairy & eggs|Skim milk|g|34|3.4|5|0.1
dairy & eggs|Kirkland nonfat Greek yogurt|g|59|9.4|4.4|0.4
dairy & eggs|Greek yogurt 2%|g|73|10|4|2
dairy & eggs|Greek yogurt full fat|g|97|9|4|5
dairy & eggs|Plain yogurt, whole milk|g|61|3.5|4.7|3.3
dairy & eggs|Skyr|g|63|11|4|0.2
dairy & eggs|Cottage cheese, low fat|g|72|12|3|1
dairy & eggs|Cottage cheese, full fat|g|98|11|3.4|4.3
dairy & eggs|Kirkland low-moisture mozzarella|g|276|27.5|3.6|17.4
dairy & eggs|Mozzarella, fresh|g|280|22|2|20
dairy & eggs|Cheddar cheese|g|403|25|1.3|33|w
dairy & eggs|Parmesan|g|431|38|4|29|w
dairy & eggs|Feta|g|264|14|4|21
dairy & eggs|Halloumi|g|321|21|2|25|w
dairy & eggs|Cream cheese|g|342|6|4|34|w
dairy & eggs|Labneh|g|160|7|4|13
dairy & eggs|Ricotta|g|174|11|3|13
dairy & eggs|String cheese|unit|80|7|1|6
dairy & eggs|Cheese slice|unit|60|3.5|1|5
dairy & eggs|Heavy cream|g|340|2.8|2.7|36|w
dairy & eggs|Sour cream|g|198|2.4|4.6|19
dairy & eggs|Protein milk (ready to drink, 330 ml)|unit|160|25|8|3
grains & bread|Jasmine rice, dry|g|360|7|80|0.6
grains & bread|Jasmine rice, cooked|g|130|2.5|28|0.3
grains & bread|Brown rice, cooked|g|123|2.7|26|1
grains & bread|Basmati rice, cooked|g|121|3.5|25|0.4
grains & bread|Sticky rice, cooked|g|97|2|21|0.2
grains & bread|Rice bowl (Taiwan, about 200 g)|unit|280|5|61|0.6
grains & bread|Oats, rolled, dry|g|379|13|68|6.5
grains & bread|Oatmeal, cooked with water|g|71|2.5|12|1.5
grains & bread|Pasta, dry|g|371|13|75|1.5
grains & bread|Pasta, cooked|g|158|5.8|31|0.9
grains & bread|Egg noodles, cooked|g|138|4.5|25|2
grains & bread|Rice noodles, cooked|g|108|1.8|24|0.2
grains & bread|Udon, cooked|g|105|2.6|21|0.4
grains & bread|Soba, cooked|g|99|5|21|0.1
grains & bread|Ramen noodles, instant (packet)|unit|380|8|52|15
grains & bread|Quinoa, cooked|g|120|4.4|21|1.9
grains & bread|Couscous, cooked|g|112|3.8|23|0.2
grains & bread|Bulgur, cooked|g|83|3.1|19|0.2
grains & bread|Freekeh, cooked|g|110|4.5|21|0.6
grains & bread|White bread slice|unit|75|2.6|14|1
grains & bread|Whole-wheat bread slice|unit|80|4|13|1.1
grains & bread|Sourdough slice|unit|90|3.5|18|0.5
grains & bread|Bagel|unit|270|11|53|1.7
grains & bread|English muffin|unit|130|5|25|1
grains & bread|Pita bread (large)|unit|165|5.5|33|0.7
grains & bread|Arabic flatbread (khubz)|unit|240|8|48|1.5
grains & bread|Fabryco 8" tortilla|unit|113|2.8|19.8|2.5
grains & bread|Flour tortilla 10"|unit|210|5.5|35|5
grains & bread|Corn tortilla|unit|52|1.4|11|0.7
grains & bread|Croissant|unit|231|4.7|26|12
grains & bread|Granola|g|471|10|64|20|w
grains & bread|Cornflakes|g|357|7.5|84|0.4
grains & bread|Muesli|g|367|10|66|6
grains & bread|Rice cake|unit|35|0.7|7.3|0.3
grains & bread|Crackers|g|440|9|70|14
grains & bread|Potato, raw|g|77|2|17|0.1
grains & bread|Potato, boiled|g|87|1.9|20|0.1
grains & bread|Sweet potato, baked|g|90|2|21|0.2
grains & bread|French fries|g|312|3.4|41|15
grains & bread|Mashed potato|g|113|2|17|4.2
grains & bread|Corn on the cob|unit|90|3.3|19|1.4
fruit|Banana|g|89|1.1|23|0.3
fruit|Banana, medium|unit|105|1.3|27|0.4
fruit|Apple|g|52|0.3|14|0.2
fruit|Apple, medium|unit|95|0.5|25|0.3
fruit|Orange|unit|62|1.2|15|0.2
fruit|Mandarin|unit|47|0.7|12|0.3
fruit|Pear|unit|101|0.6|27|0.2
fruit|Grapes|g|69|0.7|18|0.2
fruit|Strawberries|g|32|0.7|7.7|0.3
fruit|Blueberries|g|57|0.7|14|0.3
fruit|Raspberries|g|52|1.2|12|0.7
fruit|Mango|g|60|0.8|15|0.4
fruit|Pineapple|g|50|0.5|13|0.1
fruit|Watermelon|g|30|0.6|7.6|0.2
fruit|Papaya|g|43|0.5|11|0.3
fruit|Guava|g|68|2.6|14|1
fruit|Dragon fruit|g|57|0.4|13|0.1
fruit|Lychee|g|66|0.8|17|0.4
fruit|Kiwi|unit|42|0.8|10|0.4
fruit|Peach|unit|59|1.4|14|0.4
fruit|Pomegranate seeds|g|83|1.7|19|1.2
fruit|Dates, medjool|unit|66|0.4|18|0
fruit|Dates, dried|g|282|2.5|75|0.4
fruit|Figs, fresh|unit|37|0.4|10|0.2
fruit|Raisins|g|299|3.1|79|0.5
fruit|Dried apricots|g|241|3.4|63|0.5
fruit|Avocado|g|160|2|8.5|15
fruit|Avocado, half|unit|120|1.5|6.4|11
vegetables|Mixed vegetables|g|35|2|7|0.2
vegetables|Broccoli|g|34|2.8|7|0.4
vegetables|Spinach|g|23|2.9|3.6|0.4
vegetables|Kale|g|49|4.3|9|0.9
vegetables|Lettuce|g|15|1.4|2.9|0.2
vegetables|Cucumber|g|15|0.7|3.6|0.1
vegetables|Tomato|g|18|0.9|3.9|0.2
vegetables|Cherry tomatoes|g|18|0.9|3.9|0.2
vegetables|Carrot|g|41|0.9|10|0.2
vegetables|Bell pepper|g|31|1|6|0.3
vegetables|Onion|g|40|1.1|9.3|0.1
vegetables|Mushrooms|g|22|3.1|3.3|0.3
vegetables|Zucchini|g|17|1.2|3.1|0.3
vegetables|Eggplant|g|25|1|6|0.2
vegetables|Cauliflower|g|25|1.9|5|0.3
vegetables|Green beans|g|31|1.8|7|0.2
vegetables|Asparagus|g|20|2.2|3.9|0.1
vegetables|Cabbage|g|25|1.3|5.8|0.1
vegetables|Bok choy|g|13|1.5|2.2|0.2
vegetables|Water spinach (kong xin cai)|g|19|2.6|3.1|0.2
vegetables|Bean sprouts|g|30|3|6|0.2
vegetables|Corn kernels|g|86|3.3|19|1.4
vegetables|Peas|g|81|5.4|14|0.4
vegetables|Edamame, shelled|g|121|12|9|5
vegetables|Salad, side (no dressing)|unit|20|1.2|4|0.2
legumes|Chickpeas, cooked|g|164|8.9|27|2.6
legumes|Lentils, cooked|g|116|9|20|0.4
legumes|Black beans, cooked|g|132|8.9|24|0.5
legumes|Kidney beans, cooked|g|127|8.7|23|0.5
legumes|Fava beans (ful), cooked|g|110|7.6|20|0.4
legumes|Baked beans|g|94|4.8|17|0.4
legumes|Split peas, cooked|g|118|8.3|21|0.4
legumes|Mung beans, cooked|g|105|7|19|0.4
nuts & fats|Mixed nuts|g|607|20|21|54|w
nuts & fats|Almonds|g|579|21|22|50|w
nuts & fats|Walnuts|g|654|15|14|65|w
nuts & fats|Cashews|g|553|18|30|44|w
nuts & fats|Pistachios|g|560|20|28|45|w
nuts & fats|Peanuts|g|567|26|16|49|w
nuts & fats|Peanut butter|g|588|25|20|50|w
nuts & fats|Almond butter|g|614|21|19|56|w
nuts & fats|Tahini|g|595|17|21|54|w
nuts & fats|Chia seeds|g|486|17|42|31|w
nuts & fats|Flax seeds|g|534|18|29|42|w
nuts & fats|Pumpkin seeds|g|559|30|11|49|w
nuts & fats|Sunflower seeds|g|584|21|20|51|w
nuts & fats|Sesame seeds|g|573|18|23|50|w
nuts & fats|Olive oil|g|884|0|0|100|w
nuts & fats|Vegetable oil|g|884|0|0|100|w
nuts & fats|Sesame oil|g|884|0|0|100|w
nuts & fats|Coconut oil|g|862|0|0|100|w
nuts & fats|Butter|g|717|0.9|0.1|81|w
nuts & fats|Ghee|g|900|0|0|100|w
nuts & fats|Olives|g|115|0.8|6|11
nuts & fats|Dark chocolate 70%|g|598|7.8|46|43|w
snacks & sweets|Milk chocolate|g|535|7.7|59|30|w
snacks & sweets|Potato chips|g|536|7|53|35|w
snacks & sweets|Popcorn, air-popped|g|387|13|78|4.5
snacks & sweets|Popcorn, butter|g|535|7|55|33|w
snacks & sweets|Pretzels|g|380|10|80|3
snacks & sweets|Cookie (chocolate chip)|unit|78|1|10|4
snacks & sweets|Brownie|unit|230|3|30|11
snacks & sweets|Donut, glazed|unit|240|3|31|12
snacks & sweets|Muffin, blueberry|unit|380|5|55|16
snacks & sweets|Ice cream, vanilla|g|207|3.5|24|11
snacks & sweets|Frozen yogurt|g|159|4|24|5
snacks & sweets|Honey|g|304|0.3|82|0
snacks & sweets|Sugar|g|387|0|100|0
snacks & sweets|Jam|g|250|0.4|62|0.1
snacks & sweets|Nutella|g|539|6|58|31|w
snacks & sweets|Protein bar|unit|200|20|22|7
snacks & sweets|Granola bar|unit|190|3|29|7
snacks & sweets|Rice crackers (senbei)|g|400|7|85|2
snacks & sweets|Gummy candy|g|343|7|77|0
snacks & sweets|Pineapple cake (Taiwan)|unit|180|2|25|8
snacks & sweets|Baklava|unit|165|2.5|18|10
snacks & sweets|Kunafa|g|380|7|45|19
snacks & sweets|Maamoul (date)|unit|130|2|18|6
drinks|Black coffee|unit|2|0.3|0|0
drinks|Americano|unit|10|0.5|1.5|0
drinks|Latte (whole milk, 350 ml)|unit|190|10|15|10
drinks|Latte (skim, 350 ml)|unit|125|12|17|0.3
drinks|Cappuccino (350 ml)|unit|120|7|10|6
drinks|Flat white|unit|110|6|9|6
drinks|Tea, unsweetened|unit|2|0|0.5|0
drinks|Arabic coffee (qahwa)|unit|5|0.2|1|0
drinks|Mint tea with sugar|unit|60|0|15|0
drinks|Bubble milk tea, full sugar (700 ml)|unit|500|4|90|14
drinks|Bubble milk tea, half sugar (700 ml)|unit|380|4|65|14
drinks|Milk tea, no pearls, less sugar|unit|220|3|35|8
drinks|Soy milk, unsweetened|g|33|2.9|1.8|1.6
drinks|Soy milk, sweetened|g|54|3|6|1.8
drinks|Oat milk|g|48|1|7|1.5
drinks|Almond milk, unsweetened|g|15|0.6|0.3|1.2
drinks|Orange juice|g|45|0.7|10|0.2
drinks|Apple juice|g|46|0.1|11|0.1
drinks|Coca-Cola (330 ml)|unit|139|0|35|0
drinks|Diet soda|unit|1|0|0|0
drinks|Sports drink (500 ml)|unit|130|0|34|0
drinks|Energy drink (250 ml)|unit|110|0|28|0
drinks|Coconut water|g|19|0.7|3.7|0.2
drinks|Beer (330 ml)|unit|145|1.5|12|0
drinks|Wine (150 ml)|unit|125|0.1|4|0
drinks|Smoothie, fruit (400 ml)|unit|230|3|52|1
drinks|Ayran / laban (250 ml)|unit|90|4.5|7|4.5
supplements|Whey isolate|scoop|120|30|2|0.5
supplements|Whey concentrate|scoop|130|24|4|2
supplements|Casein|scoop|120|24|4|1
supplements|Plant protein|scoop|120|21|5|2
supplements|Mass gainer|scoop|650|30|120|6
supplements|Creatine|scoop|0|0|0|0
supplements|Collagen peptides|scoop|70|18|0|0
supplements|Fish oil capsule|unit|10|0|0|1
supplements|Electrolyte mix|unit|10|0|2|0
taiwanese|Beef noodle soup (bowl)|unit|600|35|70|18
taiwanese|Braised pork rice (lu rou fan, small)|unit|420|12|58|16
taiwanese|Chicken rice (ji rou fan)|unit|350|15|60|5
taiwanese|Pork chop rice bento|unit|850|35|95|35
taiwanese|Chicken leg bento|unit|900|40|95|38
taiwanese|Fried chicken cutlet (ji pai)|unit|600|35|30|36
taiwanese|Gua bao|unit|290|11|30|14
taiwanese|Scallion pancake|unit|300|6|35|15
taiwanese|Danbing (egg crepe)|unit|300|11|30|15
taiwanese|Xiao long bao (each)|unit|45|2.5|4.5|2
taiwanese|Potstickers / dumplings (each)|unit|55|2.5|5.5|2.5
taiwanese|Boiled dumplings (each)|unit|45|2.5|5|1.5
taiwanese|Fan tuan (rice roll)|unit|450|12|65|15
taiwanese|Oyster omelette|unit|400|14|35|22
taiwanese|Stinky tofu, fried (portion)|unit|350|17|15|25
taiwanese|Tea egg|unit|75|6.5|1|5
taiwanese|Soy milk (Taiwanese breakfast, 400 ml)|unit|150|10|18|4
taiwanese|Youtiao (fried dough stick)|unit|230|4|25|13
taiwanese|Turnip cake (lo bak go), pan-fried|unit|200|3|26|9
taiwanese|Sesame noodles (ma jiang mian)|unit|550|15|65|25
taiwanese|Wonton soup|unit|300|17|30|12
taiwanese|Hot pot, lean meat & vegetables (portion)|unit|550|45|25|28
taiwanese|7-Eleven onigiri|unit|190|4.5|38|2
taiwanese|7-Eleven tea egg & sweet potato|unit|250|7|42|5
taiwanese|Sweet potato, roasted (convenience store)|unit|200|3|46|0.3
taiwanese|Mango shaved ice|unit|450|5|100|4
taiwanese|Douhua (tofu pudding)|unit|200|8|35|3
middle eastern|Hummus|g|166|7.9|14|9.6
middle eastern|Baba ganoush|g|128|2.5|9|10
middle eastern|Ful medames|g|130|7|17|4
middle eastern|Falafel (each)|unit|57|2.3|5.4|3
middle eastern|Falafel wrap|unit|520|16|65|22
middle eastern|Chicken shawarma wrap|unit|550|35|50|23
middle eastern|Beef shawarma wrap|unit|600|32|50|30
middle eastern|Shawarma plate, chicken|unit|750|50|65|32
middle eastern|Shish tawook (skewer)|unit|190|28|2|8
middle eastern|Kofta kebab (skewer)|unit|250|17|3|19
middle eastern|Mansaf (plate)|unit|900|50|80|40
middle eastern|Maqluba (plate)|unit|650|30|75|25
middle eastern|Kabsa, chicken (plate)|unit|750|40|90|25
middle eastern|Mandi, chicken (plate)|unit|800|45|95|26
middle eastern|Musakhan (portion)|unit|650|35|45|36
middle eastern|Mujaddara|g|150|6|23|4
middle eastern|Tabbouleh|g|120|2|10|8.5
middle eastern|Fattoush|g|90|1.5|8|6
middle eastern|Fattoush with dressing (bowl)|unit|250|4|22|17
middle eastern|Lentil soup (bowl)|unit|230|13|35|5
middle eastern|Manakish, zaatar|unit|450|10|50|23
middle eastern|Manakish, cheese|unit|520|20|50|26
middle eastern|Kibbeh, fried (each)|unit|190|9|13|11
middle eastern|Stuffed vine leaves (each)|unit|45|0.8|6|2
middle eastern|Labneh sandwich|unit|330|11|40|14
middle eastern|Shakshuka (portion)|unit|330|18|15|22
middle eastern|Foul & falafel breakfast plate|unit|650|25|75|28
middle eastern|Knafeh with cheese (piece)|unit|400|9|45|20
middle eastern|Zaatar|g|276|9|40|10
eating out|Big Mac|unit|550|25|45|30
eating out|McChicken|unit|400|14|39|21
eating out|Chicken McNuggets (6)|unit|250|14|15|15
eating out|Fries, medium|unit|320|4|43|15
eating out|Cheeseburger|unit|300|15|33|13
eating out|Whopper|unit|660|28|49|40
eating out|KFC Original Recipe breast|unit|390|39|11|21
eating out|Subway 6" turkey|unit|280|18|46|3.5
eating out|Pizza slice, cheese|unit|285|12|36|10
eating out|Pizza slice, pepperoni|unit|313|13|35|13
eating out|Chicken Caesar salad|unit|450|35|15|28
eating out|Burrito, chicken|unit|700|40|75|25
eating out|Burrito bowl, chicken (no tortilla)|unit|550|42|55|17
eating out|Poke bowl, salmon|unit|600|30|70|20
eating out|Sushi roll (8 pieces)|unit|300|9|56|4
eating out|Salmon nigiri (each)|unit|60|3.5|8|1.5
eating out|Fried rice (plate)|unit|650|18|85|25
eating out|Pad thai (plate)|unit|700|25|85|28
eating out|Chicken curry with rice|unit|750|35|90|26
eating out|Spaghetti bolognese (plate)|unit|650|30|80|22
eating out|Fish and chips|unit|850|35|80|45
eating out|Club sandwich|unit|580|30|45|30
eating out|Grilled chicken wrap|unit|450|32|45|15
eating out|Steak and potatoes (plate)|unit|850|55|50|45
sauces|Ketchup|g|112|1.2|26|0.1
sauces|Mayonnaise|g|680|1|0.6|75|w
sauces|Light mayonnaise|g|260|0.9|9|24
sauces|Mustard|g|66|4|6|3.3
sauces|Soy sauce|g|53|8|4.9|0.6
sauces|Sriracha|g|93|1.9|19|0.9
sauces|BBQ sauce|g|172|0.8|41|0.6
sauces|Sweet chili sauce|g|200|0.3|50|0.1
sauces|Ranch dressing|g|430|1.3|6|45|w
sauces|Caesar dressing|g|450|2.5|3|48|w
sauces|Vinaigrette|g|290|0.2|10|28|w
sauces|Garlic sauce (toum)|g|600|1|6|62|w
sauces|Tahini sauce|g|280|8|10|24|w
sauces|Pesto|g|418|5|8|42|w
sauces|Salsa|g|36|1.5|7|0.2
sauces|Hoisin sauce|g|220|3.3|44|3.4
sauces|Peanut sauce|g|360|10|25|26|w
sauces|Oyster sauce|g|51|1.4|11|0.3
`;

export const FOOD_LIBRARY: LibFood[] = RAW.trim()
  .split('\n')
  .map((line) => {
    const [category, name, unit, kcal, protein, carbs, fat, flags] = line.split('|').map((v) => v.trim());
    return {
      category: category as FoodCategory,
      name: name ?? '',
      unitType: unit === 'g' ? 'per100g' : (unit as FoodUnitType),
      kcal: Number(kcal),
      protein: Number(protein),
      carbs: Number(carbs),
      fat: Number(fat),
      ...(flags?.includes('w') ? { weighDontGuess: true } : {}),
    };
  });

/** Bump when foods are added, so phones that already have the list get the new ones. */
export const FOOD_LIBRARY_VERSION = 2;

/**
 * Sensible targets from bodyweight and goal: protein 1.8–2.2 g/kg, fat
 * 0.7–1.0 g/kg, calories from a moderate-activity maintenance estimate.
 * A starting point only; the Food screen says so and lets you change them.
 */
export function suggestTargets(kg: number, goal: 'muscle' | 'strength' | 'fat-loss' | 'athletic' | 'general' | 'glutes') {
  const maintain = Math.round((kg * 32) / 50) * 50;
  const kcal = goal === 'fat-loss' ? maintain - 450 : goal === 'muscle' || goal === 'glutes' ? maintain + 200 : maintain;
  const r = (n: number) => Math.round(n / 5) * 5;
  return {
    kcal,
    protein: { min: r(kg * 1.8), max: r(kg * 2.2) },
    fat: { min: r(kg * 0.7), max: r(kg * 1.0) },
  };
}
