'use strict';
// The flight games come from Polestar_Arcade's TOC (Maps/Arcade.lua, Arcade.ReadGames): its X-Polestar-Games
// list gives the games and their order, a game's X-Polestar-Game-<id> field its name, author, command and
// gamepad support, so a game added there needs no change in Polestar. Freedoom Arcade, Sky Jewels and Tetris
// keep Polestar's own words; a new game gets its words from its name and author. Without the list (an older
// Polestar_Arcade, or none) the three games are as before. Against the real Core, Theme, Nav, Maps and UI on the
// small travel world of tests/lua/stub_maps.lua, with the real Polestar_Arcade loaded on the first Play.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runAddon } = require('./helpers/lua');
const { findLua } = require('../tools/lib/lua');

const skip = (() => {
	try {
		findLua();
		return false;
	} catch {
		return 'no Lua 5.1';
	}
})();

const FILES = ['Core/Core.xml', 'Theme/Theme.xml', 'Nav/Nav.xml', 'Maps/Maps.xml', 'UI/UI.xml'];

// Polestar_Arcade's TOC fields, read before Polestar loads, as the client gives them.
const toc = (fields) =>
	`stub.addonMeta.Polestar_Arcade = { ${Object.entries(fields)
		.map(([k, v]) => `[${JSON.stringify(k)}] = ${JSON.stringify(v)}`)
		.join(', ')} }`;

// A game Polestar_Arcade would hand Arcade.Register as its folder loads.
const PRELUDE = `
stub.addons[#stub.addons + 1] = { name = "Polestar_Arcade", reason = "DEMAND_LOADED" }
local M, A, UI = Polestar.Maps, Polestar.Arcade, Polestar.UI
local m = stub.maps
Polestar.Nav.RegisterTravelData(m.travel, true)
Polestar.CharState().flags.taxi = { [1] = true, [2] = true, [3] = true }
local function takeoff(seconds)
	M.CharTable("flightTimes")["1>3"] = seconds
	m.openTaxi(1, { 3, 2 })
	TakeTaxiNode(2)
	m.board()
	stub.advance(1)
end
local function fake()
	local g = { open = false }
	function g.Open() g.open = true return true end
	function g.Close() g.open = false return true end
	function g.IsOpen() return g.open end
	return g
end
local function ids()
	local out = {}
	for _, g in ipairs(A.All()) do out[#out + 1] = g.id end
	return out
end
local function chat()
	local out = {}
	for _, s in ipairs(stub.messages) do out[#out + 1] = (s:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")) end
	return out
end
`;

function run(script, fields) {
	return runAddon({
		stubs: ['stub_world.lua', 'stub_maps.lua', 'stub_ui.lua'],
		before: 'stub.maps.useWorld(); stub.maps.place(0, 800); stub.world.faction = "Alliance"\n' + (fields ? toc(fields) : ''),
		addons: [{ name: 'Polestar', files: FILES }],
		login: true,
		script: PRELUDE + script,
	}).emitted;
}

const MINE = {
	'X-Polestar-Games': 'skyjewels, tetris, Mine',
	'X-Polestar-Game-mine': 'My Game; author=Someone; command=mine; gamepad',
};

test('without a list in the TOC the three games are as before', { skip }, () => {
	const [out] = run(`emit({ ids = ids(), commands = { A.ResumeCommand("freedoom"), A.ResumeCommand("skyjewels"), A.ResumeCommand("tetris") } })`);
	assert.deepEqual(out.ids, ['freedoom', 'skyjewels', 'tetris']);
	assert.deepEqual(out.commands, ['/polestar arcade', '/polestar jewels', '/polestar tetris']);
});

test('a game the TOC lists is a game: its words, its command, the flight card and the landing', { skip }, () => {
	const [out] = run(
		`
		local g = A.All()[4]
		local words = { name = g.name, credit = g.credit, play = g.play, menu = g.menu, pad = g.pad, command = g.command,
			paused = g.paused, landed = g.landed:format(A.ResumeCommand("mine")) }
		local mine = fake()
		A.Register("mine", mine)
		Polestar.RunCommand("mine")
		local byCommand = mine.open and A.Active() == "mine"
		mine.Close()
		Polestar.Set("arcade.game", "mine")
		takeoff(300)
		local card = stub.frame("PolestarArcadeOffer")
		local button = card and card:IsShown() and card.Ask.Games.mine
		local first = button and button:IsShown()
		if button then button:Click() end
		local opened = mine.open
		stub.advance(400)
		emit({ ids = ids(), words = words, byCommand = byCommand, first = first, opened = opened, closed = not mine.open,
			choice = Polestar.Get("arcade.game"), chat = chat() })`,
		MINE,
	);
	assert.deepEqual(out.ids, ['freedoom', 'skyjewels', 'tetris', 'mine'], 'the list\'s order, Freedoom Arcade first when the list leaves it out');
	assert.deepEqual(out.words, {
		name: 'My Game', credit: 'My Game by Someone', play: 'Play My Game', menu: 'play My Game by Someone', pad: true, command: 'mine',
		paused: 'My Game is saved and paused.', landed: 'Landed. My Game is saved and paused: type /polestar mine to continue.',
	});
	assert.equal(out.byCommand, true, '/polestar mine opens it');
	assert.equal(out.first, true, 'the flight card has its button');
	assert.equal(out.opened, true, 'the card\'s button plays it');
	assert.equal(out.closed, true, 'it is put away for the landing');
	assert.equal(out.choice, 'mine');
});

test('a known game keeps Polestar\'s words and command, and a new game never takes a command that is taken', { skip }, () => {
	const [out] = run(
		`
		local by = {}
		for _, g in ipairs(A.All()) do by[g.id] = { name = g.name, command = g.command or false } end
		emit({ ids = ids(), by = by })`,
		{
			'X-Polestar-Games': 'early, tetris, freedoom, helpme, early, bad-id!',
			'X-Polestar-Game-early': 'Early Bird; command=tetris',
			'X-Polestar-Game-tetris': 'Not Tetris; command=blocks',
			'X-Polestar-Game-helpme': 'Help Me; command=help',
		},
	);
	assert.deepEqual(out.ids, ['early', 'tetris', 'freedoom', 'helpme'], 'a listed id once, an id that is no id left out');
	assert.deepEqual(out.by, {
		early: { name: 'Early Bird', command: false },
		tetris: { name: 'Tetris', command: 'tetris' },
		freedoom: { name: 'Freedoom Arcade', command: 'arcade' },
		helpme: { name: 'Help Me', command: false },
	});
});

test('a name in the client\'s language, and no escape sequences or format codes from the TOC', { skip }, () => {
	const [out] = run(
		`
		local g = A.All()[2]
		emit({ name = g.name, credit = g.credit, fight = g.fight:format("/polestar x") })`,
		{
			'X-Polestar-Games': 'x',
			'X-Polestar-Game-x': '|cffff0000Bad|r 100%s; author=A|Hb',
			'X-Polestar-Game-x-enUS': 'name=Good 100%s',
		},
	);
	assert.deepEqual(out, {
		name: 'Good 100s', credit: 'Good 100s by A||Hb',
		fight: 'Good 100s is saved and paused for the fight: type /polestar x to continue.',
	});
});

test('the settings\' picker lists the games the TOC lists, and a search finds the new one', { skip }, () => {
	const [out] = run(
		`
		UI.LoadOptions()
		local O = Polestar.UI.Options
		local control
		for _, p in ipairs(O.Kit.pages) do
			for _, t in ipairs(p.tabs) do
				for _, s in ipairs(t.sections) do
					for _, c in ipairs(s.controls) do if rawget(c, "key") == "arcade.game" then control = c end end
				end
			end
		end
		local values = {}
		for _, ch in ipairs(O.Kit.choicesOf(control)) do values[#values + 1] = ch.value end
		local found = false
		for _, g in ipairs(O.Search("my game")) do
			for _, c in ipairs(g.controls) do if rawget(c, "key") == "arcade.game" then found = true end end
		end
		emit({ values = values, found = found })`,
		MINE,
	);
	assert.deepEqual(out.values, ['freedoom', 'skyjewels', 'tetris', 'mine', 'none']);
	assert.equal(out.found, true, 'a search for the new game finds the picker');
});
