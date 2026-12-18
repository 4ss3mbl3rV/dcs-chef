import { describe, it, expect } from 'vitest';
import { serialise, parseRecipeFile, fileNameFor, suggestName } from '../src/lib/recipeFile';

const recipe = [
  { op: 'From Base64', args: ['A-Za-z0-9+/=', true] },
  { op: 'Gunzip', args: [], disabled: true },
  { op: 'XOR', args: [{ string: 'ab', option: 'Hex' }, 'Standard', false], breakpoint: true },
];

describe('recipe files', () => {
  it('round-trips name, args and flags', () => {
    const text = serialise({ name: 'Malware triage', description: 'PS loader', recipe });
    const v = JSON.parse(text);
    expect(v.dcsChef).toBe(1);
    expect(v.name).toBe('Malware triage');
    expect(typeof v.savedAt).toBe('string');
    const back = parseRecipeFile(text);
    expect(back.name).toBe('Malware triage');
    expect(back.description).toBe('PS loader');
    expect(back.recipe).toEqual([
      { op: 'From Base64', args: ['A-Za-z0-9+/=', true], disabled: false, breakpoint: false },
      { op: 'Gunzip', args: [], disabled: true, breakpoint: false },
      { op: 'XOR', args: [{ string: 'ab', option: 'Hex' }, 'Standard', false], disabled: false, breakpoint: true },
    ]);
  });
  it('opens plain JSON arrays and CyberChef recipes', () => {
    expect(parseRecipeFile('[{"op":"To Hex","args":["Space"]}]', 'x').recipe[0].op).toBe('To Hex');
    const cc = parseRecipeFile("From_Base64('A-Za-z0-9+/=',true,false)Gunzip()", 'cc');
    expect(cc.name).toBe('cc');
    expect(cc.recipe.map((s) => s.op)).toEqual(['From Base64', 'Gunzip']);
    expect(parseRecipeFile('\uFEFF[{"op":"Gunzip","args":[]}]').recipe.length).toBe(1);
  });
  it('makes safe file names', () => {
    expect(fileNameFor('From Base64 → Gunzip')).toBe('From-Base64-Gunzip.dcschef.json');
    expect(fileNameFor('a/b\\c:*?"<>|')).toBe('abc.dcschef.json');
    expect(fileNameFor('ສູດຖອດລະຫັດ')).toBe('ສູດຖອດລະຫັດ.dcschef.json');
    expect(fileNameFor('ถอดรหัส ไฟล์')).toBe('ถอดรหัส-ไฟล์.dcschef.json');
    expect(fileNameFor('')).toBe('recipe.dcschef.json');
    expect(suggestName(recipe)).toBe('From Base64 → XOR');
  });
});
