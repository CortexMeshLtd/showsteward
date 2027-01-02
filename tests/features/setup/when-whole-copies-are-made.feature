Feature: When whole copies are made

  @screen @84/when-it-runs @setup/time-that-is-no-time @setup/next-backup-shown @setup/no-next-time-when-off
  Scenario: I choose how often, and the page says when the next one is
    Given it is "Monday 21:00"
    And backups are made "after each stream"
    When I open the Backups and moving page
    Then the page says:
      | words                                       |
      | A whole copy to a folder, after each stream |
      | After your next stream                      |
    When I choose "Every day" for "When"
    And I set "Time" to "25:90"
    Then the page says:
      | words                               |
      | A whole copy to a folder, every day |
      | Type a time such as 04:00.          |
      | Tomorrow at 04:00                   |
    When I set "Time" to "05:30"
    And I go to another page and come back
    Then the page says:
      | words                               |
      | A whole copy to a folder, every day |
      | Tomorrow at 05:30                   |
    When I choose "Every week" for "When"
    And I choose "Friday" for "Day"
    And I set "Time" to "22:00"
    And I go to another page and come back
    Then the page says:
      | words                                |
      | A whole copy to a folder, every week |
      | Friday at 22:00                      |
    When I turn off "A whole copy to a folder, every week"
    Then I am told "Whole copies to a folder are off"
    And "Next backup" says "Off. Switch it on above to make backups on this schedule; Back up now works at any time."

  @screen @setup/copy-due-while-live
  Scenario: The page says a backup is waiting for my stream to end
    Given backups are made "every day at 21:30"
    And it is "Monday 21:00"
    And I am live
    And it is "Monday 21:35"
    When I open the Backups and moving page
    Then "Next backup" says "Due at 21:30 · waits until your stream ends"

  @core @setup/copy-after-each-stream @setup/quick-restart-makes-one-copy
  Scenario: One backup 2 minutes after each stream, even when I restart it quickly
    Given I am live
    And backups are made "after each stream"
    When my stream ends
    And 119 seconds pass
    And my stream starts
    And 10 minutes pass
    Then no backup is made
    When my stream ends
    And 119 seconds pass
    Then no backup is made
    When 1 second passes
    Then 1 backup is made

  @core @setup/backed-up-by-hand-before-it-was-due
  Scenario: I back up by hand just after my stream, so no second backup is made
    Given I am live
    And backups are made "after each stream"
    When my stream ends
    And 1 minute passes
    And I press "Back up now"
    Then 1 backup is made
    When 10 minutes pass
    Then no backup is made

  @core @setup/daily-copy-waits-for-the-stream
  Scenario: A backup never starts during my stream or a rehearsal
    Given I am live
    And everything the pre-show check looks at is fine
    And backups are made "every day at 21:30"
    When it is "Friday 21:30"
    Then no backup is made
    When my stream ends
    And 2 minutes pass
    Then 1 backup is made
    When I start a rehearsal
    And it is "Saturday 21:30"
    Then no backup is made
    When I end the rehearsal
    And 2 minutes pass
    Then 1 backup is made

  @core @setup/weekly-copy-on-its-day @84/switched-off-keeps-choices
  Scenario: A backup every week on its day, until I turn it off
    Given it is "Thursday 12:00"
    And backups are made "every week on Friday at 22:00"
    When it is "Friday 21:59"
    Then no backup is made
    When it is "Friday 22:00"
    Then 1 backup is made
    When I turn off "A whole copy to a folder"
    And 7 days pass
    Then no backup is made
    When I turn on "A whole copy to a folder"
    Then my settings are:
      | setting | is            |
      | Folder  | D:\My backups |
      | When    | Every week    |
      | Day     | Friday        |
      | Time    | 22:00         |

  @core @setup/missed-while-closed @setup/close-now-makes-it-later
  Scenario: What was missed while ShowSteward was closed is made once it opens
    Given backups are made "every day at 04:00"
    And a backup is being made
    When I close ShowSteward
    And I start ShowSteward
    And 2 minutes pass
    Then the folder "D:\My backups" has:
      | file         |
      | a new backup |
    When I close ShowSteward
    And 1 day passes
    And I start ShowSteward
    And 2 minutes pass
    Then 1 backup is made
    When I close ShowSteward
    And 5 days pass
    And I start ShowSteward
    And 2 minutes pass
    Then 1 backup is made

  @core @setup/cut-short-with-the-schedule-off
  Scenario: A backup I asked for and cut short is made once ShowSteward opens, with the schedule off
    Given backups are made "every day at 04:00"
    And I turned off "A whole copy to a folder"
    And a backup is being made
    When I close ShowSteward
    And I start ShowSteward
    And 2 minutes pass
    Then the folder "D:\My backups" has:
      | file         |
      | a new backup |
    When I close ShowSteward
    And I start ShowSteward
    And 1 day passes
    Then no backup is made

  @core @setup/clocks-change
  Scenario Outline: The time stays the same when the clocks change
    Given it is "<night> 00:30"
    And backups are made "every day at 04:00"
    When it is "<night> 03:59"
    Then no backup is made
    When it is "<night> 04:00"
    Then 1 backup is made

    Examples:
      | night           |
      | 28 March 2027   |
      | 31 October 2027 |

  @core @setup/back-up-now-while-live @setup/stream-starts-during-a-copy
  Scenario: A backup runs slowly while I am live
    Given a backup is being made
    When my stream starts
    Then the backup is "running slowly"
    When the backup is finished
    Then 1 backup is made
    When I press "Back up now"
    Then the backup is "running slowly"
    When the backup is finished
    Then 1 backup is made
    And I am live

  @core @setup/copy-pauses-for-dropped-frames
  Scenario: OBS starts dropping frames while a backup is being made
    Given I am live
    And a backup is being made
    When OBS starts dropping frames
    Then the backup is "paused"
    When OBS stops dropping frames
    Then the backup is "running slowly"

  @core @setup/wait-for-the-backup
  Scenario: Quitting asks once, and waits for the backup
    Given a backup is being made
    When I quit ShowSteward from the tray icon
    Then I am asked "A backup is being made"
    When I answer "Wait for it"
    Then ShowSteward is still open, and waits for the backup
    When the backup is finished
    Then 1 backup is made
    And I am not asked anything
    And ShowSteward closes by itself

  @core @setup/quit-with-a-copy-due
  Scenario: I quit just after my stream, before its backup has started
    Given I am live
    And backups are made "after each stream"
    When my stream ends
    And 1 minute passes
    And I quit ShowSteward from the tray icon
    Then I am asked "A backup is due"
    When I answer "Wait for it"
    Then 1 backup is made
    And ShowSteward closes by itself

  @by-hand @to-build @84/quit-during-backup
  Scenario: Quit from the tray with every window closed
    Given a long backup is being made
    And every window is closed
    When I choose "Quit" in the menu of ShowSteward's icon in the tray
    Then I am asked "A backup is being made"
    And I can press:
      | button      |
      | Wait for it |
      | Close now   |
