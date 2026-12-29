/**
 * The ready-made avatars offered in the lobby (Dave, 25 Dec: "a simple choice of avatars on the scene player with the means to move to the wardrobe for a richer set
 * of choices"): each a figure as it comes, or in an outfit from the wardrobe (js/wardrobe.js) with a hat; its picture data/looks/<id>.jpg (taken in the wardrobe with __scene.chooseLook, setMe
 * and snapMe, in turn).
 * Which of them a world offers: scene.json world.looks, or MODERN.
 */
export const LOOKS = {
  lady: { label: 'Lady', body: 'lady' }, lord: { label: 'Lord', body: 'lord' }, nun: { label: 'Nun', body: 'nun' }, monk: { label: 'Monk', body: 'monk' },
  alewife: { label: 'Alewife', body: 'alewife' }, groom: { label: 'Groom', body: 'groom' }, rider: { label: 'Rider', body: 'rider' }, guard: { label: 'Castle guard', body: 'guard', hat: 'kettle-hat' }, lutenist: { label: 'Lute player', body: 'lutenist' }, drummer: { label: 'Drummer', body: 'drummer' }, flutist: { label: 'Flute player', body: 'flutist' }, harpist: { label: 'Harp player', body: 'harpist' },
  farmer: { label: 'Farmer', body: 'male_adult_08', wear: { outfit: 'groom', cloths: { cloth: { fabric: 'linen', colour: '#b08a4c' }, second: { fabric: 'wool', colour: '#5a4632' } } }, hat: 'straw-hat' },
  maid: { label: 'Maid', body: 'female_adult_01', wear: { outfit: 'alewife', cloths: { cloth: { fabric: 'wool', colour: '#3f5f86' } } } },
  shirt: { label: 'Shirt and jeans', body: 'female_adult_01' }, blazer: { label: 'Blazer', body: 'female_adult_05' }, suit: { label: 'Trouser suit', body: 'business_female_01' },
  leather: { label: 'Leather jacket', body: 'female_adult_04' }, casual: { label: 'Shirt', body: 'male_adult_08' }, business: { label: 'Business suit', body: 'business_male_01' },
  denim: { label: 'Denim jacket', body: 'male_adult_12' }, tweed: { label: 'Tweed jacket', body: 'male_adult_03' },
  miniskirt: { label: 'Jumper and miniskirt', body: 'miniskirt' }
};
/** Each set's ready-made avatars, in order (js/wardrobe.js SETS). */
export const MODERN = ['shirt', 'casual', 'blazer', 'business', 'suit', 'denim', 'leather', 'tweed', 'miniskirt'];
export const LOOK_SETS = { modern: MODERN, medieval: Object.keys(LOOKS).filter((id) => !MODERN.includes(id)) };
