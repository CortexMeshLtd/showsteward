Feature: A whole copy of my set-up in a folder I choose

  @screen @84/words-and-off-at-first @84/choose-folder @setup/switching-on-asks-for-a-folder
  Scenario: Whole copies are off until I choose a folder and turn them on
    Given I have just installed ShowSteward
    And I have the folder "D:\My backups"
    When I open the Backups and moving page
    Then "A whole copy to a folder" is off
    And the page says:
      | words                                                                              |
      | stored locally on this computer, and we have no access to them                     |
      | The newest 10 of each part are kept, and one a day for 7 days.                     |
      | they can't help if this computer is lost or replaced: a whole copy to a folder can |
      | not your animations, pictures, sounds or music, and never your sign-in details     |
      | The backup goes only where you put it, and we have no access to it.                |
    When I turn on "A whole copy to a folder"
    Then I am asked for a folder
    When I choose no folder
    Then "A whole copy to a folder" is off
    When I press "Choose a folder…"
    And I choose the folder "D:\My backups"
    Then "Folder" says "D:\My backups"
    And "A whole copy to a folder" is off

  @screen @setup/cancelled-folder-leaves-nothing
  Scenario: I close the folder question without choosing
    Given I am on the Backups and moving page
    When I press "Choose a folder…"
    Then I am offered the folder "Documents\ShowSteward backups"
    When I choose no folder
    Then the page has no "Folder"
    And the folder I was offered is gone again

  @screen @setup/where-the-folder-is
  Scenario Outline: The page says what the folder can save me from
    Given the folder "<folder>" is on "<where>"
    And I am on the Backups and moving page
    When I press "Choose a folder…"
    And I choose the folder "<folder>"
    Then the page says "<words>"

    Examples:
      | folder                 | where                          | words                                                                                                                                                |
      | C:\Backups             | the same disk as ShowSteward   | This folder is on the same disk as ShowSteward. It helps if your settings go wrong, not if the disk fails. Another drive or a cloud folder is safer. |
      | C:\Me\OneDrive\Backups | my OneDrive                    | This folder is in OneDrive. OneDrive's own app copies it to the cloud, and OneDrive's own terms cover it there.                                      |
      | C:\Me\Dropbox\Backups  | my Dropbox                     | This folder is in Dropbox. Dropbox's own app copies it to the cloud, and Dropbox's own terms cover it there.                                         |
      | E:\Backups             | a USB drive                    | E: is a removable drive. Backups are made only while it is plugged in; one that is missed is made the next time it is.                               |
      | \\\\ATTIC\Backups      | another computer on my network | This folder is on another computer on your network. Backups are made only while this computer can reach it.                                          |

  @core @84/back-up-now @setup/two-backups-in-one-minute
  Scenario: I make two backups in the same minute
    Given I am signed in to Twitch as "comedymonkey"
    And backups are made "after each stream"
    And it is "22 December 2026 23:14"
    When I press "Back up now"
    Then the folder "D:\My backups" has:
      | file                                                              |
      | ShowSteward backup comedymonkey 2026-12-22 23-14.showsteward-backup |
    And the backups open with:
      | password        |
      | none, in any zip tool |
    When I press "Back up now"
    Then the folder "D:\My backups" has:
      | file                                                                    |
      | ShowSteward backup comedymonkey 2026-12-22 23-14.showsteward-backup     |
      | ShowSteward backup comedymonkey 2026-12-22 23-14 (2).showsteward-backup |
    And the file "ShowSteward backup comedymonkey 2026-12-22 23-14.showsteward-backup" is as I left it

  @core @setup/what-is-in-a-backup @setup/what-is-never-in-a-backup
  Scenario: Everything I made is in a backup, and nothing secret
    Given I have something in every part of ShowSteward
    And backups are made "after each stream"
    And my backups are locked with "eightlong8"
    When I press "Back up now"
    Then the new backup has none of these:
      | what                                        |
      | my sign-ins to Twitch, Ko-fi and Discord    |
      | the key I typed into a web request          |
      | the password that locks my backups          |
      | the music files in a folder of mine         |
      | a read-aloud voice of my own                |
    And the new backup has:
      | what                |
      | my alerts           |
      | my commands         |
      | my animations       |
      | my pictures         |
      | my sounds           |
      | my layouts          |
      | my notes on viewers |

  @core @setup/one-backup-at-a-time @setup/stopping-a-backup @setup/no-restore-during-a-backup
  Scenario: Only one backup is made at a time, and I can stop it
    Given I have the backup "Monday"
    And a backup is being made
    When I press "Back up now"
    Then I am told "A backup is being made already."
    When I restore the backup "Monday"
    Then I am told "A backup is being made. Wait for it to finish, or stop it, then try again."
    When I press "Stop"
    Then the folder "D:\My backups" has:
      | file   |
      | Monday |
    And the backup "Monday" is as I left it
    And my backups don't need my attention
    When I press "Back up now"
    And the backup is finished
    Then the folder "D:\My backups" has:
      | file         |
      | Monday       |
      | a new backup |

  @screen @setup/last-backup-says-it-was-checked @setup/room-the-copies-take @setup/how-many-limits
  Scenario: The page says how the last backup went, and how many are kept
    Given it is "Monday 03:59"
    And I have the backup "Monday", with:
      | what | is     |
      | Size | 640 MB |
    And it is "Monday 21:00"
    When I open the Backups and moving page
    Then these say:
      | what             | says                                                                                                                                         |
      | Last backup      | Today at 04:00 · 640 MB · not locked · read back and checked · saved to the folder                                                           |
      | How many to keep | The newest 10 that ShowSteward made in this folder. About 640 MB each, so about 6.3 GB in all. Files it didn't make are never removed.       |
    When I set "How many to keep" to "0"
    Then "How many to keep" says "A number from 1 to 100."
    When I set "How many to keep" to "101"
    Then "How many to keep" says "A number from 1 to 100."
    When I set "How many to keep" to "100"
    And I go to another page and come back
    Then "How many to keep" is set to "100"
    When I set "How many to keep" to "1"
    And I go to another page and come back
    Then "How many to keep" is set to "1"

  @core @84/how-many-to-keep @setup/removed-copy-in-activity @setup/other-files-stay @setup/old-folder-left-alone
  Scenario: Only the newest are kept, and nothing that isn't ShowSteward's own is removed
    Given "How many to keep" is set to "2"
    And the folder "D:\My backups" has:
      | file          | made by                                  |
      | Holiday.jpg   | me                                       |
      | My best one   | ShowSteward, and I renamed it            |
      | Friday        | ShowSteward, and I changed it            |
      | Attic         | another copy of ShowSteward              |
      | Monday        | ShowSteward                              |
      | Tuesday       | ShowSteward                              |
    When I press "Back up now"
    Then the folder "D:\My backups" has:
      | file         |
      | Holiday.jpg  |
      | My best one  |
      | Friday       |
      | Attic        |
      | Tuesday      |
      | a new backup |
    And Activity says "Backup saved to D:\My backups"
    And Activity says "Older backup removed: Monday (keeping the newest 2)"
    When I set "How many to keep" to "1"
    And I choose the folder "E:\Backups" for my backups
    And I press "Back up now"
    Then the folder "E:\Backups" has:
      | file         |
      | a new backup |
    And the folder "D:\My backups" is as I left it

  @by-hand @to-build @84/real-onedrive-folder
  Scenario: A backup in my OneDrive reaches the cloud
    Given my real OneDrive has the folder for my backups
    When I press "Back up now"
    Then the backup is on OneDrive's website once its app has caught up

  @by-hand @to-build @84/usb-and-network-drives
  Scenario: A real USB drive is unplugged and comes back
    Given my real USB drive has the folder for my backups
    When I unplug the drive
    And I press "Back up now"
    Then the page says "This backup wasn't made"
    And nothing is saved anywhere else
    When I plug the drive back in
    And I press "Try again"
    Then the backup is on the drive
    And the page has no "This backup wasn't made"
