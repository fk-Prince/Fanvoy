import { h, type FunctionalComponent, type PropType } from 'vue';
import { icons, type IconName } from '~/utils/icons';

/** Decoration beside words. A button with only an icon needs a name of its own (aria-label). */
const AppIcon: FunctionalComponent<{ name: IconName }> = ({ name }) =>
  h('svg', {
    'viewBox': '0 0 24 24', 'width': 20, 'height': 20, 'fill': 'none', 'stroke': 'currentColor', 'stroke-width': 1.9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    'aria-hidden': 'true', 'focusable': 'false', 'innerHTML': icons[name],
  });
AppIcon.props = { name: { type: String as PropType<IconName>, required: true } };

export default AppIcon;
