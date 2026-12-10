import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import Text from '@/components/themed/Text';
import { useAppTheme } from '@/hooks/useAppTheme';

type DonutItem = {
  amount: number;
  color: string;
  label: string;
};

type CategoryDonutProps = {
  items: DonutItem[];
  subtitle: string;
  title: string;
};

const tickCount = 96;
const chartSize = 220;
const tickHeight = 22;
const tickWidth = 4;
// Leaves a 6px gap inside the tick ring (inner diameter chartSize - 2 * tickHeight).
const centerSize = 164;

// The total must stay on one line: a wrap splits it mid-number
// ("Rp. 12.106 / .000"). The font steps down as the digit count goes up, so a
// short amount stays large and a billion rupiah still fits at a readable size.
// Sized against "Rp." amounts in the 140px the centre leaves for text; every
// other currency prefix is no wider. adjustsFontSizeToFit on the Text is only a
// backstop for large system font scales.
const getCenterTitleFontSize = (title: string): number => {
  const digits = title.replace(/\D/g, '').length;
  if (digits <= 6) return 22;
  if (digits === 7) return 21;
  if (digits === 8) return 20;
  if (digits === 9) return 19;
  if (digits === 10) return 17;
  if (digits === 11) return 16;
  return 15;
};

export default function CategoryDonut({ items, subtitle, title }: CategoryDonutProps) {
  const { colors } = useAppTheme();
  const tickColors = useMemo(() => {
    const positiveItems = items.filter((item) => item.amount > 0);
    const total = positiveItems.reduce((sum, item) => sum + item.amount, 0);

    if (!total) {
      return Array.from({ length: tickCount }, () => colors.border);
    }

    const cumulativeItems = positiveItems.reduce<Array<DonutItem & { end: number }>>((segments, item) => {
      const previousEnd = segments[segments.length - 1]?.end ?? 0;
      segments.push({
        ...item,
        end: previousEnd + item.amount / total,
      });
      return segments;
    }, []);

    return Array.from({ length: tickCount }, (_, index) => {
      const tickPoint = (index + 0.5) / tickCount;
      return (
        cumulativeItems.find((item) => tickPoint <= item.end)?.color ??
        cumulativeItems[cumulativeItems.length - 1]?.color
      );
    });
  }, [colors.border, items]);

  return (
    <View style={styles.wrap} accessibilityRole="image">
      <View style={styles.chart}>
        {tickColors.map((tickColor, index) => (
          <View
            key={index}
            style={[
              styles.tick,
              {
                backgroundColor: tickColor,
                transform: [{ rotate: `${(360 / tickCount) * index}deg` }, { translateY: -chartSize / 2 + tickHeight / 2 }],
              },
            ]}
          />
        ))}
        <View style={[styles.center, { backgroundColor: colors.background, borderColor: colors.border }]}>
          <Text
            adjustsFontSizeToFit
            minimumFontScale={0.5}
            numberOfLines={1}
            style={[styles.centerTitle, { fontSize: getCenterTitleFontSize(title) }]}>
            {title}
          </Text>
          <Text style={[styles.centerSubtitle, { color: colors.textMuted }]}>{subtitle}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    borderRadius: centerSize / 2,
    borderWidth: 1,
    height: centerSize,
    justifyContent: 'center',
    paddingHorizontal: 12,
    position: 'absolute',
    width: centerSize,
  },
  centerSubtitle: {
    fontSize: 13,
    marginTop: 2,
    textAlign: 'center',
  },
  centerTitle: {
    fontWeight: '600',
    textAlign: 'center',
  },
  chart: {
    alignItems: 'center',
    height: chartSize,
    justifyContent: 'center',
    width: chartSize,
  },
  tick: {
    borderRadius: tickWidth / 2,
    height: tickHeight,
    left: chartSize / 2 - tickWidth / 2,
    position: 'absolute',
    top: chartSize / 2 - tickHeight / 2,
    width: tickWidth,
  },
  wrap: {
    alignItems: 'center',
    paddingVertical: 14,
  },
});
