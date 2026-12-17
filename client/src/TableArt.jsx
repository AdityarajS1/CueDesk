import './table-art.css';

const white = '#fffdf0';
const black = '#1e242c';
const red = '#e62e35';
const yellow = '#ffd533';
const pink = '#fa8daf';
const blue = '#2446c2';
const green = '#178659';
const brown = '#a14b27';
const orange = '#ff8f16';
const purple = '#732b9f';

const poolColors = [
  yellow, red, blue, purple, black, orange, green, brown, yellow,
  blue, red, purple, orange, green, brown
];

function rack(snooker) {
  const balls = [];
  let number = 0;
  for (let column = 0; column < 5; column++) {
    for (let row = 0; row <= column; row++) {
      const spacing = snooker ? 5 : 6.3;
      const x = (snooker ? 68 : 66) + column * spacing * 0.44;
      const y = 50 + (row - column / 2) * spacing;
      balls.push([x, y, snooker ? red : poolColors[number], !snooker && number >= 8]);
      number++;
    }
  }
  return balls;
}

const poolBreak = [[24, 50, white], ...rack(false)];
const snookerBreak = [
  [17, 56, white], [24, 34, green], [24, 50, brown], [24, 66, yellow],
  [50, 50, blue], [65, 50, pink], ...rack(true), [88, 50, black]
];
const poolInPlay = [
  [15, 39, yellow], [23, 72, white], [32, 30, blue, true], [42, 61, red],
  [58, 43, black], [67, 72, orange, true], [71, 26, green], [83, 53, purple, true],
  [52, 79, blue], [88, 19, red, true]
];
const snookerInPlay = [
  [16, 43, white], [24, 34, green], [24, 50, brown], [24, 66, yellow],
  [47, 31, red], [50, 50, blue], [58, 71, red], [64, 50, pink],
  [69, 60, red], [71, 52, red], [71, 43, red], [77, 48, red], [83, 27, red],
  [62, 26, red], [88, 52, black], [81, 78, red], [41, 73, red]
];

export default function TableArt({ table }) {
  const snooker = table.type === 'Snooker';
  let balls = snooker ? snookerBreak : poolBreak;
  if (table.session) balls = snooker ? snookerInPlay : poolInPlay;
  return (
    <span className={'table-art ' + (snooker ? 'green-felt' : 'blue-felt')} aria-hidden="true">
      <span className="cloth">
        {snooker && <i className="baulk" />}
        {balls.map(([x, y, color, striped], index) => (
          <i key={index} className={striped ? 'ball stripe' : 'ball'} style={{
            left: x + '%', top: (table.id.endsWith('3') && table.session ? 100 - y : y) + '%',
            '--ball': color
          }} />
        ))}
      </span>
      {[0, 1, 2, 3, 4, 5].map(index => <i key={index} className={'pocket p' + index} />)}
    </span>
  );
}
