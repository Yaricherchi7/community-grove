import { context, requestExpandedMode } from '@devvit/web/client';

const startButton = getElement<HTMLButtonElement>('#start-button');
const titleElement = getElement<HTMLHeadingElement>('#title');
const username = context?.username;

startButton.addEventListener('click', (event) => {
  requestExpandedMode(event, 'game');
});

titleElement.textContent = username
  ? `u/${username}, your tree is waiting`
  : 'Plant your tree. Grow the grove.';

function getElement<ElementType extends Element>(
  selector: string
): ElementType {
  const element = document.querySelector<ElementType>(selector);

  if (!element) {
    throw new Error(`Missing element: ${selector}`);
  }

  return element;
}
