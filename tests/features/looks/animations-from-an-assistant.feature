Feature: An assistant helps with my animations and commands

  Background:
    Given my assistant is connected, and may:
      | permission |
      | Look       |
      | Set up     |
    And the theme "Neon" is on stream

  @core @32a/list-animations @32a/copy-and-undo @32a/copy-one-animation
  Scenario: It lists my animations and copies two, and Undo takes a copy away
    Given I have the animation "Night pop"
    When my assistant asks to "Read the animation list"
    Then my assistant gets every animation, mine and ShowSteward's, each with its folder
    When my assistant asks to 'Copy the animation "Hype burst" as "Purple pop"'
    And my assistant asks to 'Copy the animation "Neon · Follow" as "Night follow"'
    Then my animations are:
      | name         | folder |
      | Purple pop   | Base   |
      | Night follow | Neon   |
      | Night pop    | Base   |
    And the AI assistants page lists:
      | line                                  | buttons |
      | Copied an animation as "Night follow" | Undo    |
      | Copied an animation as "Purple pop"   | Undo    |
      | Read the animation list               |         |
    When Kettle_Kat follows me
    Then the alerts play with:
      | who        | alert  | animation |
      | Kettle_Kat | follow | Neon's    |
    When I undo 'Copied an animation as "Purple pop"'
    Then there is no animation "Purple pop"
    And the animation "Hype burst" is as I left it

  @core @32a/pick-for-raid
  Scenario: A raid animation it picks is for one theme only, and one Undo takes all of it back
    Given my assistant copied the animation "Neon · Raid" as "Night raid", for raids in the theme "Neon"
    When OtherStreamer raids me with 42 viewers
    Then the alerts play with:
      | who           | alert | animation  |
      | OtherStreamer | raid  | Night raid |
    When OtherStreamer's raid alert finishes
    And 2 seconds pass
    And I put the theme "Marquee" on stream
    And OtherStreamer raids me with 42 viewers
    Then the alerts play with:
      | who           | alert | animation |
      | OtherStreamer | raid  | Marquee's |
    When OtherStreamer's raid alert finishes
    And 2 seconds pass
    And I put the theme "Neon" on stream
    And I undo 'Copied an animation as "Night raid"'
    And OtherStreamer raids me with 42 viewers
    Then I am told "All of it was undone."
    And there is no animation "Night raid"
    And the alerts play with:
      | who           | alert | animation |
      | OtherStreamer | raid  | Neon's    |

  @core @looks/asks-before-its-animation-plays
  Scenario: An animation it made goes on stream only when I say so
    Given my assistant copied the animation "Neon · Raid" as "Night raid"
    When my assistant asks to 'Play "Night raid" for raids in the theme "Neon"'
    Then I am asked:
      | question                 | why                                               |
      | Change what "Raid" plays | "Night raid" is an animation with HTML of its own |
    When I answer "Not now"
    And OtherStreamer raids me with 42 viewers
    Then the alerts play with:
      | who           | alert | animation |
      | OtherStreamer | raid  | Neon's    |


  @core @32a/kept-after-restart
  Scenario: What it did can still be undone after a restart
    Given my assistant copied the animation "Neon · Follow" as "Night follow"
    When ShowSteward restarts
    Then the AI assistants page lists:
      | line                                  | buttons |
      | Copied an animation as "Night follow" | Undo    |
    When I undo 'Copied an animation as "Night follow"'
    Then there is no animation "Night follow"

  @screen @looks/assistant-changes-what-i-have-open
  Scenario: The assistant changes an animation while I have it open
    Given I have the animation "Purple pop" open
    When the animation "Purple pop" is changed by my assistant
    Then "HTML" has the words "<p>my assistant's change</p>"

  @core @32a/add-command
  Scenario: It adds a command, and Undo works once and never throws away my own words
    When my assistant asks to "Add the !discord command", with:
      | what  | is                       |
      | Reply | Join us: discord.gg/cosy |
    Then the command "!discord" has:
      | what  | is                       |
      | Reply | Join us: discord.gg/cosy |
    And the AI assistants page lists:
      | line                       | buttons |
      | Added the !discord command | Undo    |
    When I change the command "!discord" to have:
      | what  | is           |
      | Reply | My own words |
    And I undo "Added the !discord command"
    Then I am told "The !discord command has changed since then, so undoing this would lose that change."
    And the command "!discord" is as I left it
    When my assistant asks to "Add the !lurk command"
    And I undo "Added the !lurk command"
    Then there is no command "!lurk"
    And the AI assistants page lists:
      | line                    | note   | buttons |
      | Added the !lurk command | Undone |         |

  @screen @32a/delete-command-asks
  Scenario: It has to ask before it deletes something
    Given I have the command "!discord"
    When my assistant asks to "Delete the !discord command"
    Then I am asked "My assistant asks to"
    And the page says "Delete the !discord command"
    And I can press:
      | button  |
      | Not now |
      | Allow   |

  @screen @looks/what-became-of-each-request
  Scenario: Its page says what became of each thing it asked for
    Given my assistant has done:
      | what                              | became of it |
      | Asked to create an animation      | was refused  |
      | Asked to delete the !lurk command | I said no    |
      | Deleted the !old command          | I allowed it |
      | Added the !new command            | I undid it   |
    When I open the AI assistants page
    Then the AI assistants page lists:
      | line                              | note                | buttons |
      | Added the !new command            | Undone              |         |
      | Deleted the !old command          | You allowed it      | Undo    |
      | Asked to delete the !lurk command | You chose “Not now” |         |
      | Asked to create an animation      | Refused             |         |

  @core @looks/answer-to-a-delete
  Scenario: A command goes only when I allow it, and Undo brings it back
    Given I have the command "!discord", with:
      | what  | is                       |
      | Reply | Join us: discord.gg/cosy |
    When my assistant asks to "Delete the !discord command"
    Then the command "!discord" is on
    When 50 seconds pass
    Then my assistant is told "The streamer did not answer on their PC in time, so it was not done."
    And the command "!discord" is on
    When my assistant asks to "Delete the !discord command"
    And I answer "Not now"
    Then my assistant is told:
      | words                                                         |
      | The streamer chose "Not now" on their PC, so it was not done. |
    And the command "!discord" is on
    When my assistant asks to "Delete the !discord command"
    And I answer "Allow"
    Then there is no command "!discord"
    And my assistant is told "The streamer allowed this on their PC."
    And the AI assistants page lists:
      | line                                 | note                                        | buttons |
      | Deleted the !discord command         | You allowed it                              | Undo    |
      | Asked to delete the !discord command | You chose “Not now”                         |         |
      | Asked to delete the !discord command | Nobody answered in time, so it was not done |         |
    When I undo "Deleted the !discord command"
    Then the command "!discord" is as I left it
