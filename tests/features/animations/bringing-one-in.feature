Feature: Bringing in an animation somebody sent me

  @screen @32/file-shown-first @32/checked-and-fonts-included @32/preview-before-adding @32/cancel-adds-nothing
  Scenario: I see it, and see it play, before anything is added
    Given I have the file "party.showsteward-anim", with:
      | what      | is                            |
      | Folder    | my exports folder             |
      | Size      | 130 KB                        |
      | Animation | Party                         |
      | Made by   | OtherStreamer                 |
      | Licence   | Free to use, please credit me |
      | Fonts     | Plumbo                        |
    When I bring in the file "party.showsteward-anim"
    Then the page says:
      | words                         |
      | party.showsteward-anim        |
      | 130 KB                        |
      | from your exports folder      |
      | Safe to add                   |
      | Fonts included: 1 (Plumbo).   |
      | Party                         |
      | Made by OtherStreamer         |
      | Free to use, please credit me |
    When I press "Preview before adding"
    Then I am told "Playing a preview"
    And only "Party" is playing
    And nothing is saved
    When I go to another page
    Then there is no animation "Party"

  @screen @animations/added-and-shown
  Scenario: Add it, and once more to a theme's folder
    Given I have the file "party.showsteward-anim", with:
      | what      | is                      |
      | Animation | Party                   |
      | Files     | Pink card.png, clip.mov |
      | Fonts     | none                    |
    When I bring in the file "party.showsteward-anim"
    Then the page says "Fonts included: none"
    And "Goes in" is set to "Base animations"
    When I press "Add it"
    And 2 seconds pass
    Then the page says "Re-saving 2 of 2"
    When every file has had its turn
    Then I am told "Added as Party"
    And "Base animations" opens
    And "Party" is chosen
    When I bring in the file "party.showsteward-anim"
    And I set "Goes in" to "Cosy"
    And I press "Add it"
    Then "Cosy" opens
    And "Party (2)" is chosen

  @screen @animations/give-it-another-name
  Scenario: I already have one with that name
    Given I have these animations:
      | name   |
      | Leaves |
      | Party  |
    And I have the file "party.showsteward-anim", with:
      | what      | is    |
      | Animation | Party |
    When I bring in the file "party.showsteward-anim"
    Then the page says 'You already have an animation called "Party"'
    And "Keep both" is chosen
    When I choose "Give it a different name"
    And I type "" in "The name to give it"
    And I press "Add it"
    Then the page says "Type a name for it."
    When I type "Leaves" in "The name to give it"
    And I press "Add it"
    Then the page says 'You already have an animation called "Leaves".'
    When I type "Big party" in "The name to give it"
    And I press "Add it"
    Then I am told "Added as Big party"

  @core @32/add-to-library @32/same-name-keeps-both
  Scenario: Keep both, or replace mine with it
    Given I have the animation "Party", with:
      | what  | is   |
      | Words | Mine |
    And "!party" plays the animation "Party"
    And I have the file "party.showsteward-anim", with:
      | what      | is            |
      | Animation | Party         |
      | Words     | Theirs        |
      | Files     | Pink card.png |
    When I add the file "party.showsteward-anim", with:
      | what      | is              |
      | Goes in   | Base animations |
      | Same name | Keep both       |
    And I test the animation "Party (2)"
    Then viewers see "Theirs"
    And viewers see "Pink card.png"
    And the file "Pink card.png" is added
    And the animation "Party" is as I left it
    When I add the file "party.showsteward-anim", with:
      | what      | is              |
      | Goes in   | Base animations |
      | Same name | Replace mine    |
    And 10 seconds pass
    And Kettle_Kat says "!party" in chat
    Then viewers see "Theirs"
    And my animations are:
      | name      | folder          |
      | Party     | Base animations |
      | Party (2) | Base animations |

  @core @animations/same-files-kept-once
  Scenario: A file I already have isn't kept twice
    Given this computer can convert files
    And I added the file "Pink card.png"
    And I have the file "party.showsteward-anim", with:
      | what      | is                             |
      | Animation | Party                          |
      | Files     | Pink card.png, Goat scream.ogg |
    When I add the file "party.showsteward-anim"
    And I test the animation "Party"
    Then viewers see "Pink card.png"
    And my files are:
      | name            |
      | Goat scream.ogg |
      | Pink card.png   |
    When I add the file "party.showsteward-anim", with:
      | what      | is        |
      | Same name | Keep both |
    Then I have 2 files of my own

  @core @animations/stop-half-way
  Scenario: I stop it half way
    Given I have the file "party.showsteward-anim", with:
      | what      | is                          |
      | Animation | Party                       |
      | Files     | one.mov, two.mov, three.mov |
    When I add the file "party.showsteward-anim"
    Then the file "one.mov" is added
    When I stop adding the file "party.showsteward-anim"
    Then I am told "Cancelled. Nothing was added."
    And there is no animation "Party"
    And I have 0 files of my own

  @screen @animations/stop-on-the-page
  Scenario: Stop it while its video is being saved again
    Given I have the file "party.showsteward-anim", with:
      | what      | is                      |
      | Animation | Party                   |
      | Files     | Pink card.png, clip.mov |
    When I bring in the file "party.showsteward-anim"
    And I press "Add it"
    And 2 seconds pass
    Then the page says "Re-saving 2 of 2"
    When I press "Stop"
    Then I am told "Stopped"
    And I have 0 files of my own
    And there is no animation "Party"

  @core @animations/video-waits-until-my-stream-ends
  Scenario: A video in it waits while I am live
    Given I am live
    And I have the file "party.showsteward-anim", with:
      | what      | is       |
      | Animation | Party    |
      | Files     | clip.mov |
    When I add the file "party.showsteward-anim"
    Then the file "clip.mov" waits for my stream to end
    And there is no animation "Party"
    When my stream ends
    Then the animation "Party" has:
      | what   | is              |
      | Folder | Base animations |

  @core @animations/friends-computer
  Scenario: It looks the same on my friend's computer
    Given I have the animation "My text pop", with:
      | what  | is                                 |
      | Files | Pink card.png, Goat scream, Plumbo |
    When I export the animation "My text pop"
    And a friend with none of my files adds the file "my-text-pop.showsteward-anim"
    And I test the animation "My text pop"
    Then viewers see "Pink card.png"
    And on stream, the words of "My text pop" are in the font "Plumbo"
    And viewers can hear "Goat scream"

  @by-hand @to-build @32/double-click-opens-import
  Scenario: Double-click the file
    Given ShowSteward is installed
    And I have the file "party.showsteward-anim"
    When I double-click it in File Explorer
    Then the Studio opens
    And the page says "party.showsteward-anim"
    And I can press "Add it"
    And nothing is saved

  @core @animations/file-from-an-older-showsteward
  Scenario: A file from before animations were HTML
    Given I have the file "old.showsteward-anim", with:
      | what      | is                                      |
      | Made with | ShowSteward before animations were HTML |
      | Animation | Old party                               |
      | Words     | Hello, {user}                           |
      | Files     | Pink card.png, Goat scream              |
      | Length    | 5 s                                     |
    When I add the file "old.showsteward-anim"
    Then the animation "Old party" has:
      | what   | is                         |
      | Words  | Hello, {user}              |
      | Files  | Pink card.png, Goat scream |
      | Length | 5 s                        |

  @core @real-overlay @32/older-file-plays
  Scenario: One from before animations were HTML looks, moves and sounds as it did
    Given I have the file "old.showsteward-anim", with:
      | what          | is                                      |
      | Made with     | ShowSteward before animations were HTML |
      | Animation     | Old party                               |
      | Words         | Hello, {user}                           |
      | Words come in | from the left, for 1 second             |
      | Files         | Pink card.svg, Goat scream              |
      | Length        | 5 s                                     |
    When I add the file "old.showsteward-anim"
    And I test the animation "Old party"
    Then on stream, the words of "Old party" come in from the left for 1 second, to where they were
    And on stream, "Pink card.svg" is where it was in "Old party"
    And viewers can hear "Goat scream"
    When 5 seconds pass
    Then nothing shows on stream
