Feature: Backups that can't be restored

  @core @84a/damaged-and-locked-files @setup/backup-from-a-newer-version @setup/no-room-to-restore
  Scenario Outline: A file that can't be used changes nothing
    Given I have the file "Old PC", with:
      | what   | is       |
      | Really | <really> |
    When I restore the backup "Old PC"
    Then I am told "<told>"
    And everything of mine is as it was

    Examples:
      | really                                        | told                                                           |
      | a backup that was cut short                   | This backup is damaged and can't be used. Nothing was changed. |
      | a photo                                       | This file isn't a ShowSteward backup.                          |
      | a backup I deleted a moment ago               | That file can't be found. It may have been moved or removed.   |
      | a backup from a newer ShowSteward             | Update ShowSteward first                                       |
      | a backup with more files than my disk has room for | There isn't room to put this backup back                  |

  @core @setup/wrong-backup-password @setup/backup-password-asked-every-time
  Scenario: A locked backup needs its password every time
    Given I have the backup "Old PC", locked with "eightlong8"
    When I open the backup "Old PC" with the password "eightlong9"
    Then I am told "That password doesn't open this backup"
    When I open the backup "Old PC" with the password "eightlong8"
    Then I can see what comes back
    When I choose the backup "Old PC"
    Then I can't see what comes back

  @screen @setup/locked-backup-asks-for-its-password @setup/backup-from-another-channel
  Scenario: A locked backup from another channel asks for its password, then whether I mean it
    Given I am signed in to Twitch as "comedymonkey"
    And I have the backup "Old PC", locked with "eightlong8"
    And the backup "Old PC" is from the channel "OtherStreamer"
    When I open the Backups and moving page
    And I press "Restore"
    And I open "Restore a whole backup"
    And I press "Choose a file…"
    And I choose the file "Old PC"
    Then the page says:
      | words                              |
      | This backup is locked              |
      | Type the password it was made with |
    When I type "eightlong8" in "Password"
    And I press "Open"
    Then I am asked "This backup is from another channel"
    And the question says "It was made for otherstreamer, and you're signed in here as comedymonkey."
    When I answer "Restore it anyway"
    Then the page says "What comes back"

  @core @setup/files-that-arent-what-they-say
  Scenario: A file in the backup isn't what its name says
    Given I have the backup "Old PC", with:
      | what     | is                                      |
      | Commands | !old                                    |
      | My files | party.webm, which is really a web page  |
    When I restore the backup "Old PC"
    Then my commands are:
      | name |
      | !old |
    And there is no file "party.webm"
    And "Back on air" says "1 of your files was left out: what is in it isn't a picture, video, sound or font ShowSteward can use."
