const fs = require('fs');
const readline = require('readline');

const rl = readline.createInterface({
  input: fs.createReadStream('C:/Users/ASUS/.gemini/antigravity/brain/9d1f3d5d-000a-43ee-868d-a247756ae0c0/.system_generated/logs/transcript_full.jsonl')
});

rl.on('line', (line) => {
  if (line.includes('"step_index":6876')) {
    try {
      const obj = JSON.parse(line);
      fs.writeFileSync('scratch/stage_6_2_2_prompt.txt', obj.content);
      console.log('Saved prompt to scratch/stage_6_2_2_prompt.txt, length:', obj.content.length);
    } catch (e) {
      console.error(e);
    }
  }
});
