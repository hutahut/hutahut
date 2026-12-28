/** Six words made from a key. A person compares the ones on the page with the ones the agent shows. */
import { decode, sha256, utf8, join } from './bytes.ts'

/* 256 short words that are hard to mix up. They are not the words of any wallet's recovery phrase list on purpose: these six are no secret. */
const WORDS = `acorn agate almond amber anchor antler apron arrow aspen attic autumn bagel bamboo banjo barley barrel basil basket beacon beaver beetle birch biscuit blanket blossom bonnet boulder bramble brass breeze bucket buckle burrow button cabbage cactus candle canoe canyon caramel carrot cedar cellar chalk cherry chestnut chimney cider cinder clover cobalt cocoa comet compass copper coral cotton cradle cricket crimson crystal cypress dagger daisy dandelion delta denim dewdrop dolphin donkey dragon drizzle dumpling dune ember engine falcon feather fennel fern ferry fiddle finch firefly flannel flint flute foggy forest fossil fountain foxglove freckle frost galaxy garlic garnet gazelle geyser ginger glacier glove goblet gondola granite grape gravel griddle grove gull hammock harbor harvest hazel heather hedge heron hickory honey hopper hornet iceberg igloo indigo inlet iris island ivory jackal jasmine jasper jelly jigsaw jungle juniper kayak kelp kettle kiln kingfisher kite lagoon lantern larch lava lavender lemon lentil lichen lilac linen lizard lobster locket lotus magnet mallet mango maple marble marsh meadow melon mint mitten monsoon moss muffin mulberry mustard nectar needle nettle nickel nutmeg oasis obsidian ocelot olive onyx opal orchard orchid otter paddle pancake papaya parsley peach pebble pelican pepper pewter pigeon pillow pinecone plum poppy porridge prairie pretzel puffin pumpkin quarry quartz quill quilt radish raft raisin raven reed ribbon river robin rocket rosemary saddle saffron salmon sandal sapphire satchel scarf seagull shovel silver sparrow spindle spruce squirrel stone sunset swallow tangerine teapot thicket thimble thistle thunder timber topaz tulip tundra turnip turtle umbrella valley vanilla velvet violet walnut walrus willow yarn zebra`.split(' ')
if (WORDS.length !== 256 || new Set(WORDS).size !== 256) throw new Error(`The list of words has ${WORDS.length}`)

/** 4,096 rounds, so that nobody finds a second key with the same words cheaply. */
export function phraseOf(key: string): string[] {
  let h = sha256(join(utf8('hutahut/v1/phrase\n'), decode(key)!))
  for (let i = 1; i < 4096; i++) h = sha256(h)
  return Array.from(h.subarray(0, 6), (b) => WORDS[b])
}
