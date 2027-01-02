Feature: Restoring a whole backup

  @screen @setup/no-backup-found @setup/backup-found-when-i-come-back
  Scenario: Setup on a new PC finds my backup once I have put it there
    Given I have just installed ShowSteward
    And I have the backup "Old PC"
    When I open setup
    And I press "Restore a backup"
    Then I can press "Choose a file…"
    And the page has no "We found a backup in Documents"
    When I press "Back"
    And I put the backup "Old PC" in the folder "Documents\ShowSteward backups"
    And I come back to ShowSteward
    Then "Restore a backup" says "Found in Documents"
    When I press "Restore a backup"
    Then the page says "We found a backup in Documents"

  @screen @84a/found-backup-contents @setup/restore-back-to-choose @setup/empty-copy-restores-at-once @setup/warning-only-when-there-is-something @setup/games-counted-in-what-comes-back
  Scenario: Setup on a new PC shows what comes back before it restores
    Given I have the backup "Old PC", with:
      | what          | is                        |
      | Layout groups | Default, Building, Racing |
      | Games         | Minecraft                 |
    And I have just installed ShowSteward
    And the folder "Documents\ShowSteward backups" has the backup "Old PC"
    When I open setup
    And I press "Restore a backup"
    And I press "Continue"
    Then the page says:
      | words                                                          |
      | What comes back                                                |
      | 2 layout groups                                                |
      | 1 game                                                         |
      | What doesn't come back                                         |
      | Nothing is set up on this PC yet, so nothing here is replaced. |
    When I press "Back"
    Then I can press "Choose a file…"
    And ShowSteward isn't asked to do anything
    When I press "Continue"
    And I press "Restore and start"
    Then I am not asked anything
    And ShowSteward is asked to "Restore the backup", with:
      | what   | is     |
      | Backup | Old PC |

  @screen @84a/found-in-setup
  Scenario Outline: The welcome says where it found my backup
    Given I have just installed ShowSteward
    And the folder "<folder>" has the backup "Old PC"
    When I open setup
    Then "Restore a backup" says "<words>"

    Examples:
      | folder                                 | words              |
      | Documents\ShowSteward backups          | Found in Documents |
      | OneDrive\Documents\ShowSteward backups | Found in OneDrive  |

  @screen @84a/replace-everything @setup/newest-backup-first @setup/restore-says-it-waits
  Scenario: It asks once before it replaces what I have, and waits for my stream to end
    Given I have these backups:
      | name    | made                   | made by                     |
      | Monday  | 21 December 2026 20:59 | this copy                   |
      | Attic   | 20 December 2026 20:59 | another copy of ShowSteward |
      | Tuesday | 22 December 2026 20:59 | this copy                   |
    And I am live
    And I am on the Backups and moving page
    When I open "Restore a whole backup"
    Then the list has:
      | made                      |
      | Today, 21:00              |
      | Yesterday, 21:00          |
      | Sunday 20 December, 21:00 |
    And "Sunday 20 December, 21:00" says "not made by this copy"
    When I choose "Today, 21:00"
    And I press "Continue"
    Then the page says:
      | words                                                                                |
      | This replaces everything in ShowSteward with this backup from 22 December 2026       |
      | ShowSteward first saves a whole backup of what is here now, so you can undo it.      |
    When I press "Replace everything"
    Then I am asked "Replace everything with this backup?"
    And ShowSteward isn't asked to do anything
    When I answer "Replace everything"
    Then I am not asked anything
    And the page says:
      | words                                                                                                                        |
      | Restore waits until your stream ends                                                                                         |
      | It happens by itself when the stream ends, and ShowSteward starts again then. What you have now is saved first.              |

  @core @setup/restore-finishes-setup @84a/games-come-back @setup/restored-schedule-starts-off @setup/assistants-come-back-off
  Scenario: A backup on a new PC brings everything back and finishes setup
    Given I have just installed ShowSteward
    And I have the backup "Old PC", with:
      | what           | is                                                            |
      | Commands       | !old                                                          |
      | Sub alert      | off                                                           |
      | Animations     | Party                                                         |
      | Viewers        | Kettle_Kat, with the note "Loves castles"                     |
      | Layout groups  | Default, Building                                             |
      | Games          | Minecraft, picked, with the group Building and the theme Neon |
      | Whole copies   | every day at 04:00 in the folder "E:\Old backups"             |
      | AI assistants  | on, with a key                                                |
    And the folder "Documents\ShowSteward backups" has the backup "Old PC"
    When I restore the backup "Old PC"
    Then setup is finished
    And everything in the backup "Old PC" is here
    And the game "Minecraft" is on stream
    And the theme "Neon" is on stream
    And my settings are:
      | setting                  | is                            |
      | A whole copy to a folder | off                           |
      | Folder                   | Documents\ShowSteward backups |
      | AI assistants            | off                           |
    And the keys my AI assistants had no longer work

  @core @setup/restore-replaces-everything @setup/parts-not-in-the-backup @84a/undo-then-close @setup/undo-brings-deleted-files-back @setup/undo-brings-keys-back
  Scenario: A restore replaces everything I had, and undoing it brings all of it back
    Given I have the command "!new"
    And I have the animation "Party"
    And I have the sound "Kettle whistle"
    And I have the rule "Tell my board", with:
      | what | is                                |
      | Step | Send a web request to https://board.example, with the key "k-123" |
      | Step | Play a sound: Kettle whistle |
    And "Gap between alerts" is set to "9 s"
    And I have the backup "Old PC", with:
      | what     | is                                              |
      | Commands | !old                                            |
      | Alerts   | none kept, as it is from before I changed them  |
    When I restore the backup "Old PC"
    Then my commands are:
      | name |
      | !old |
    And there is no animation "Party"
    And there is no sound "Kettle whistle"
    And "Gap between alerts" is set to "2 s"
    When I undo the restore
    Then everything of mine is as it was
    When I test the rule "Tell my board"
    And I test the animation "Party"
    Then "https://board.example" gets the request, with:
      | what | is    |
      | Key  | k-123 |
    And the rule's run says 'Played "Kettle whistle".'
    And the animation "Party" plays

  @core @setup/restore-leaves-this-pc-alone
  Scenario: What belongs to this PC stays as it is
    Given I am signed in to Twitch as "comedymonkey"
    And backups are made "every day at 04:00"
    And my windows are where I like them
    And I have the backup "Old PC", made on another PC
    When I restore the backup "Old PC"
    Then I am signed in to Twitch as "comedymonkey"
    And backups are made "every day at 04:00"
    And my windows open in the same places

  @core @setup/restored-steps-that-reach-out-wait
  Scenario Outline: A step that reaches outside ShowSteward waits until I have looked at it
    Given I have the backup "Old PC", with:
      | what | is                                                     |
      | Rule | Someone follows: <step>, then Send a chat message: "Hi" |
    When I restore the backup "Old PC"
    And Kettle_Kat follows me
    Then ShowSteward says "Hi" in chat
    And the step "<step>" doesn't run

    Examples:
      | step                                         |
      | Run a program                                |
      | Send a web request                           |
      | Post to Discord                              |
      | Unlock my front door through Home Assistant  |

  @core @84a/restore-while-live @setup/undo-waits-for-the-stream
  Scenario: Restoring and undoing both wait for my stream to end
    Given I am live
    And I have the command "!new"
    And I have the backup "Old PC", with:
      | what     | is   |
      | Commands | !old |
    When I restore the backup "Old PC"
    Then my commands are:
      | name |
      | !new |
    When my stream ends
    Then my commands are:
      | name |
      | !old |
    When my stream starts
    And I undo the restore
    Then my commands are:
      | name |
      | !old |
    When my stream ends
    Then everything of mine is as it was

  @core @setup/closed-before-the-restore
  Scenario: I close ShowSteward before my stream ends
    Given I am live
    And I have the backup "Old PC"
    When I restore the backup "Old PC"
    And I close ShowSteward
    And my stream ends
    And I start ShowSteward
    Then everything of mine is as it was
    And Activity says "Restore not made: ShowSteward closed before the stream ended. Choose the backup again to make it"

  @core @84a/drive-not-answering @setup/alerts-while-a-backup-is-read
  Scenario: A music drive that doesn't answer holds nothing up
    Given I have the backup "Old PC", with:
      | what         | is                                          |
      | Commands     | !old                                        |
      | Music folder | Z:\Music, on a network drive that is off    |
    When I restore the backup "Old PC"
    And Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays
    When 2 seconds pass
    Then my commands are:
      | name |
      | !old |
    And "Back on air" says "1 music folder is on a network, or on a drive that didn't answer. Check it in Music, Settings, Sources."

  @core @setup/restored-network-music-waits
  Scenario: Music on another computer waits for me
    Given I have the backup "Old PC", with:
      | what         | is            |
      | Music folder | \\\\ATTIC\Music |
    When I restore the backup "Old PC"
    Then "Back on air" says "1 music folder is on another computer, so it waits for you. If it's yours, press Use this folder in Music, Settings, Sources."
    And ShowSteward hasn't looked for the folder "\\ATTIC\Music"
    When I press "Use this folder" on "\\ATTIC\Music"
    Then ShowSteward looks for the folder "\\ATTIC\Music"

  @core @setup/restore-cut-off
  Scenario: The power goes in the middle of a restore
    Given I have the backup "Old PC", with:
      | what         | is                                        |
      | Commands     | !old                                      |
      | Music folder | D:\Old songs                              |
      | Animations   | Party                                     |
      | Viewers      | Kettle_Kat, with the note "Loves castles" |
      | Sounds       | Kettle whistle                            |
    When I restore the backup "Old PC"
    And my PC goes off before everything is in place
    And I start ShowSteward
    Then everything in the backup "Old PC" is here

  @core @setup/restore-fails-part-way
  Scenario: Something goes wrong part way
    Given I have the backup "Old PC"
    And one of its files can't be put in place
    When I restore the backup "Old PC"
    Then everything of mine is as it was
    And Activity says "Restore not made: ShowSteward couldn't put the backup in place, so everything is as it was before"

  @core @setup/only-three-undo-copies
  Scenario: Old undo copies don't pile up
    Given I have the backup "Old PC"
    And I have restored a backup 3 times
    When I restore the backup "Old PC"
    Then only the copies from before the newest 3 restores are kept

  @journey @setup/restore-starts-again
  Scenario: Restoring in setup starts ShowSteward again, on Home
    Given I have just installed ShowSteward
    And the folder "Documents\ShowSteward backups" has the backup "Old PC"
    When I open setup
    And I press "Restore a backup"
    And I press "Continue"
    And I press "Restore and start"
    Then ShowSteward starts again by itself
    And the dashboard says "Back on air"
    And the page has no "Restore and start"

  @journey @84a/replace-from-studio
  Scenario: Restoring from the Studio brings me back to where I was
    Given the folder "Documents\ShowSteward backups" has the backup "Old PC"
    And I am on the Backups and moving page
    When I press "Restore"
    And I open "Restore a whole backup"
    And I press "Continue"
    And I press "Replace everything"
    And I answer "Replace everything"
    Then ShowSteward starts again by itself
    And the Studio is on the Backups and moving page
    And the dashboard says "Back on air"

  @journey @84a/windows-closed-in-restart
  Scenario: The restore is finished though I close every window
    Given the folder "Documents\ShowSteward backups" has the backup "Old PC"
    And I am on the Backups and moving page
    When I press "Restore"
    And I open "Restore a whole backup"
    And I press "Continue"
    And I press "Replace everything"
    And I answer "Replace everything", and close every window before ShowSteward is back
    Then ShowSteward starts again by itself
    And the dashboard opens by itself
    And the dashboard says "Back on air"

  @by-hand @to-build @84a/real-new-computer
  Scenario: I move to a real second PC
    Given I made a backup on my first PC and it is in OneDrive or on a USB drive
    When I restore it on a second PC
    And I sign in to Twitch and press "Put back" for OBS
    And I go live from the second PC
    Then my alerts, commands, sounds and viewers are all there
