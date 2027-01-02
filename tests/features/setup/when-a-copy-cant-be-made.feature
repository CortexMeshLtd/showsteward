Feature: When a whole copy can't be made

  @screen @84/folder-gone @setup/backups-on-home @setup/show-me-the-backups
  Scenario: The folder is gone, and Home tells me after the second miss
    Given backups are made "every day at 04:00"
    And I have the backup "Monday"
    And the folder "D:\My backups" can't be found
    And I am on the Backups and moving page
    When I press "Back up now"
    Then the page says:
      | words                             |
      | This backup wasn't made           |
      | D:\My backups can't be found.     |
      | Your last backup is from today at |
    And I can press:
      | button                 |
      | Try again              |
      | Choose another folder… |
    When I open the Home page
    Then the page has no "Backups aren't being made"
    When I open the Backups and moving page
    And I press "Try again"
    And I open the Home page
    Then "Needs attention" says "Backups aren't being made"
    When I press "Show me" on "Backups aren't being made"
    Then the Backups and moving page opens
    And "A whole copy to a folder, every day" is in view
    And the page says "The last 2 backups weren't made"

  @screen @setup/old-copy-on-its-own-page
  Scenario: Home and Backups and moving say when there has been no backup for a while
    Given backups are made "every day at 04:00"
    And my last backup is 3 days old
    When I open the Home page
    Then "Needs attention" says "Backups aren't being made"
    When I open the Backups and moving page
    Then the page says "No backup for a while"

  @core @84/second-miss-on-home @setup/never-written-elsewhere
  Scenario: One miss can happen, two in a row need me, and nothing is written anywhere else
    Given it is "Monday 12:00"
    And backups are made "every day at 04:00"
    And the folder "D:\My backups" can't be found
    When it is "Tuesday 04:00"
    Then no backup is made
    And nothing is saved anywhere else
    And there is no folder "D:\My backups"
    When it is "Tuesday 05:00"
    Then my backups don't need my attention
    When it is "Wednesday 04:00"
    Then no backup is made
    And my backups need my attention

  @core @setup/missed-copy-tried-again @setup/warnings-go-after-a-good-copy
  Scenario Outline: The folder is back, and so are my backups
    Given it is "Wednesday 12:00"
    And backups are made "every day at 04:00"
    And the last 2 backups weren't made
    When <what happens>
    And 2 minutes pass
    Then 1 backup is made
    And my backups don't need my attention

    Examples:
      | what happens             |
      | it is "Thursday 04:00"   |
      | ShowSteward restarts     |
      | I press "Back up now"    |

  @core @setup/failed-copy-removes-nothing @setup/copy-reads-back-wrong @setup/no-room-for-a-copy
  Scenario Outline: A backup that goes wrong takes no earlier one away
    Given I have the backup "Monday"
    And "How many to keep" is set to "1"
    And the next backup goes wrong, as "<trouble>"
    When I press "Back up now"
    Then the folder "D:\My backups" has:
      | file   |
      | Monday |
    And the backup "Monday" is as I left it
    And I am told "Backup not made"
    And I am told "<told>"

    Examples:
      | trouble                           | told                                                                                     |
      | it reads back wrong               | The backup didn't read back correctly, so it wasn't kept                                 |
      | it needs 2 GB and 500 MB is free  | There isn't room in D:\My backups: this backup needs about 2.0 GB and 500 MB is free     |

  @core @setup/no-copy-for-too-long
  Scenario Outline: No good backup for too long
    Given backups are made "<how often>"
    And my last backup is <old> days old
    When I start ShowSteward
    Then my backups <need> my attention

    Examples:
      | how often                     | old | need       |
      | every day at 04:00            | 3   | need       |
      | every day at 04:00            | 1   | don't need |
      | every week on Friday at 22:00 | 15  | need       |
      | every week on Friday at 22:00 | 13  | don't need |
      | after each stream             | 15  | need       |
      | after each stream             | 13  | don't need |

  @core @setup/missed-copy-waits-for-the-stream
  Scenario: I am never told about it in the middle of a stream
    Given the dashboard is open
    And I am live
    And backups are made "every day at 04:00"
    And the folder "D:\My backups" can't be found
    When I press "Back up now"
    Then no backup is made
    And I am told nothing
    When my stream ends
    Then I am told "Backup not made" 1 time
    When I press "Back up now"
    Then I am told "Backup not made" 1 time

  @core @setup/file-deleted-during-a-copy
  Scenario: I delete a sound while a backup is being made
    Given I have these sounds:
      | name  |
      | Boing |
      | Honk  |
    And a backup is being made
    When I delete the sound "Boing"
    And the backup is finished
    Then 1 backup is made
    And the new backup has:
      | what           |
      | the sound Honk |
