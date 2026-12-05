import { SafeAreaView, ScrollView, StyleSheet, Text, View } from "react-native";

export default function TodayScreen() {
  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.headerCard}>
          <Text style={styles.circleBadge}>FAMILY CARE CIRCLE</Text>
          <Text style={styles.title}>Today&apos;s Care Schedule</Text>
          <Text style={styles.subtitle}>
            Shared shifts, medication checks, and family handoff notes in one place.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Latest Handoff Note</Text>
          <View style={styles.card}>
            <Text style={styles.cardMeta}>08:00 AM • Morning Shift</Text>
            <Text style={styles.cardBody}>
              Morning vitals checked and breakfast completed. Next medication dose due at 1:00 PM.
            </Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Assigned Responsibilities</Text>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>1:00 PM — Afternoon Medication & Lunch</Text>
            <Text style={styles.cardMeta}>Assigned to: Aaron • Status: Upcoming</Text>
          </View>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>5:30 PM — Evening Check-In & Dinner Prep</Text>
            <Text style={styles.cardMeta}>Assigned to: Khenso • Status: Scheduled</Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F1F5F9" },
  content: { padding: 16, gap: 16 },
  headerCard: {
    backgroundColor: "#0F172A",
    borderRadius: 16,
    padding: 20,
    gap: 6,
  },
  circleBadge: {
    color: "#38BDF8",
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
  },
  title: { color: "#FFFFFF", fontSize: 22, fontWeight: "700" },
  subtitle: { color: "#CBD5E1", fontSize: 14, lineHeight: 20 },
  section: { gap: 8 },
  sectionTitle: { color: "#334155", fontSize: 15, fontWeight: "700" },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    gap: 4,
  },
  cardTitle: { color: "#0F172A", fontSize: 15, fontWeight: "600" },
  cardMeta: { color: "#64748B", fontSize: 12, fontWeight: "500" },
  cardBody: { color: "#1E293B", fontSize: 14, lineHeight: 20 },
});
