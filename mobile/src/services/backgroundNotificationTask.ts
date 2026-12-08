import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import {
  BACKGROUND_NOTIFICATION_ACTION_TASK,
  notificationService,
} from './notificationService';

// Must be defined at module top-level so Android can spin up headless JS
// when the user taps Snooze / Cancel from the notification banner while app is killed.
if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(BACKGROUND_NOTIFICATION_ACTION_TASK)) {
  TaskManager.defineTask<Notifications.NotificationTaskPayload>(
    BACKGROUND_NOTIFICATION_ACTION_TASK,
    async ({ data, error }) => {
      if (error || !data) {
        return Notifications.BackgroundNotificationTaskResult.Failed;
      }

      if ('actionIdentifier' in data) {
        await notificationService.handleNotificationResponse(data);
        return Notifications.BackgroundNotificationTaskResult.NewData;
      }

      return Notifications.BackgroundNotificationTaskResult.NoData;
    }
  );
}
