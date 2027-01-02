Feature: Going back to an earlier set-up

  @screen @shell/nothing-to-back-up
  Scenario: My first backup, before I have changed anything
    Given I have just installed ShowSteward
    When I open the Restore from a backup page
    And I press "Back up now"
    Then I am told "Backup saved now"
    And the top line of the list says "Backed up by hand"

  @screen @32b/backup-line-contents @32b/back-up-now @32b/whole-backup-link
  Scenario: Each line says when the backup was taken, what it held and why
    Given it is "Wednesday 23 December 2026 20:00"
    And I have these backups:
      | taken            | alerts | commands | why                                  |
      | Today, 19:02     | 20     | 23       | ShowSteward did it before a change   |
      | Today, 18:00     | 20     | 22       | before I opened a set-up file        |
      | Yesterday, 23:40 | 20     | 23       | before I went back to another backup |
      | Yesterday, 21:00 | 20     | 22       | before ShowSteward was updated       |
      | Yesterday, 20:00 | 20     | 22       | before I switched profile            |
    And nothing has changed since "Today, 19:02"
    When I open the Backups and moving page
    Then "Latest backup" says "Today, 19:02 · Alerts, commands, timers and rules · taken before a change · stored locally on this PC"
    When I press "Restore"
    Then the list has:
      | when             | held                    | why                            | now     |
      | Today, 19:02     | 20 alerts · 23 commands |                                | Current |
      | Today, 18:00     | 20 alerts · 22 commands | Taken before an import         |         |
      | Yesterday, 23:40 | 20 alerts · 23 commands | Taken before a restore         |         |
      | Yesterday, 21:00 | 20 alerts · 22 commands | Taken before an update         |         |
      | Yesterday, 20:00 | 20 alerts · 22 commands | Taken before switching profile |         |
    And the page says "stored locally on this computer, and we have no access to them"
    When I press "Back up now"
    Then I am told "Backup saved now"
    And the top line of the list says "Backed up by hand"
    And the page has no "Choose a file…"
    When I press "Restore a whole backup"
    Then the Restore a whole backup page opens

  @screen @shell/what-a-restore-would-change @shell/restore-asks-first @shell/undo-on-the-message
  Scenario: I see what would change, go back, and undo it
    Given I have the backup "Yesterday, 23:40"
    And I have since done these:
      | what                              |
      | made the command !lurk            |
      | turned off the command !mods      |
      | deleted the timed message Socials |
      | turned on Try new features early  |
    When I open the Restore from a backup page
    And I choose "Yesterday, 23:40"
    Then only these would change:
      | what                     | happens    |
      | Command: "!mods"         | Goes back  |
      | Command: "!lurk"         | Removed    |
      | Timed message: "Socials" | Comes back |
      | Updates                  | Goes back  |
    When I press "Restore"
    Then I am asked "Restore yesterday, 23:40?"
    When I answer "Cancel"
    Then ShowSteward isn't asked to do anything
    And "Yesterday, 23:40" is chosen
    When I press "Restore"
    And I answer "Restore"
    Then I am told "Restored to Yesterday, 23:40"
    When I press "Undo"
    Then I am told "Put back as it was before the restore"
    And the command "!mods" is off

  @core @32b/restore-hand-made-backup @32b/undo-restore @shell/sign-ins-not-in-backups
  Scenario: I go back to a backup I made by hand, and undo that
    Given I signed in to Twitch as "comedymonkey"
    And "Try new features early" is on
    And I pressed "Back up now"
    And I turned off "Try new features early"
    And I have the command "!lurk"
    And I signed in to Twitch as "OtherStreamer"
    When I restore the backup "Backed up by hand"
    Then "Try new features early" is on
    And there is no command "!lurk"
    And I am signed in to Twitch as "OtherStreamer"
    And the newest backup says "Taken before a restore"
    And the newest backup has the command "!lurk"
    And my backups have none of these:
      | words             |
      | my Twitch sign-in |
    When I undo the restore
    Then "Try new features early" is off
    And everything else is as it was before the restore
    And I have the command "!lurk"
    And I am signed in to Twitch as "OtherStreamer"

  @core @shell/a-backup-an-hour @shell/how-many-backups-are-kept
  Scenario: A copy is kept before I change something, and they don't fill my disk
    Given I have changed no command for 2 hours
    When I change the command "!lurk" 3 times in 10 minutes
    Then there is 1 new backup
    And the newest backup has the command "!lurk" as it was before the first change
    When I change my commands every 3 hours for 9 days
    Then there are the newest 10 backups, and one a day for 7 days
    And the older backups are gone

  @screen @shell/backups-by-arrow-keys
  Scenario: The arrow keys move through the backups
    Given I have 5 backups
    When I open the Restore from a backup page
    And I choose the backup on line 2
    And I press the key "Down"
    Then the backup on line 3 is chosen, and what it would change shows
    When I press the key "End"
    Then the backup on line 5 is chosen, and what it would change shows
    When I press the key "Home"
    Then the backup on line 1 is chosen, and what it would change shows
    When I choose the backup on line 2
    And I press the key "Up"
    Then the backup on line 1 is chosen, and what it would change shows

  @screen @shell/restore-that-needs-a-restart
  Scenario: Some of what I restore counts from the next start
    Given I have a backup of the overlay's address
    When I open the Restore from a backup page
    And I choose the backup on line 1
    And I press "Restore"
    And I answer "Restore"
    Then I am told "Quit ShowSteward from the tray and open it again to finish"
    And I can press "Undo"

  @core @shell/damaged-backup-changes-nothing
  Scenario Outline: A backup that can't be used changes nothing
    Given I have the backup "Yesterday, 23:40", with:
      | what     |
      | alerts   |
      | counters |
    And <what is so>
    When I restore the backup "Yesterday, 23:40"
    Then I am told "<words>"
    And my alerts and my counters are as I left them

    Examples:
      | what is so                                                | words                                     |
      | the counters in the backup "Yesterday, 23:40" are damaged | That backup is damaged and can't be used. |
      | the backup "Yesterday, 23:40" is gone from its folder     | That backup is no longer there.           |
