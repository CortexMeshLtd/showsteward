Feature: Add my own sounds and set them up

  @screen @82/empty-page @82/add-starter-sounds @sounds/starters-added
  Scenario: From an empty page to my first starter sounds
    Given I have just installed ShowSteward
    When I open the Sounds page
    Then "Sounds" comes after "Mixer"
    And the page says "No sounds yet"
    And I can press "Add a sound"
    And "Sounds on" is on
    When I press "Add the starter sounds" on "No sounds yet"
    Then I can press:
      | button    |
      | Reactions |
      | Funny     |
      | Game      |
      | Animals   |
      | Music     |
      | Spooky    |
      | Things    |
    And nothing is ticked
    When I tick:
      | sound    |
      | #airhorn |
      | #bonk    |
      | #creeper |
    And I press "Add 3 sounds"
    Then the list has:
      | sound    | cost | wait | switched |
      | #airhorn | Free | 30 s | on       |
      | #bonk    | Free | 30 s | on       |
      | #creeper | Free | 30 s | on       |
    When I press "Add the starter sounds"
    Then "#airhorn" says "Added"
    And I can't turn on "#airhorn"

  @core @sounds/loud-starters-off @sounds/deleted-starter-returns
  Scenario: Unpleasant starter sounds are added switched off, and one I deleted can be added again
    When I add the starter sounds:
      | sound     |
      | #gunshot  |
      | #vomit    |
      | #feedback |
      | #bonk     |
    Then my sounds are:
      | name      | switched |
      | #bonk     | On       |
      | #vomit    | Off      |
      | #gunshot  | Off      |
      | #feedback | Off      |
    When I delete the sound "#bonk"
    And I add the starter sounds:
      | sound |
      | #bonk |
    Then the sound "#bonk" is on

  @screen @82/add-from-media-library @82/editor-saves-and-tests
  Scenario: A new sound is named after its file, and then saved as I change it
    Given I added the file "Air Horn (2).wav"
    And I am on the Sounds page
    When I press "Add a sound" on "No sounds yet"
    And I press "From your media library"
    And I choose "Air Horn (2).wav"
    And I press "Use this one"
    Then "Name, without the #" has the words "air-horn-2"
    And ShowSteward isn't asked to do anything
    When I press "Add"
    And I open the sound "#air-horn-2"
    And I choose its first 2 seconds as the part that plays
    And I set "Volume" to "60%"
    And I turn on "Costs points"
    And I set "Price" to "50"
    And I set "Its words" to "{user} honks"
    Then the page says "All changes saved"
    When I go to another page and come back
    Then these say:
      | what                | says            |
      | The part that plays | Plays for 2.0 s |
      | Volume              | 60%             |
      | Price               | 50              |
      | Its words           | {user} honks    |

  @core @sounds/name-refused
  Scenario Outline: A sound can't be called "<name>"
    Given I have these sounds:
      | name     |
      | #airhorn |
      | #bonk    |
    And I have the command "!hype"
    When I rename the sound "#bonk" to "#<name>"
    Then I am told:
      | words   |
      | <words> |
    And the sound "#bonk" is as I left it

    Examples:
      | name                       | words                                                                                  |
      | airhorn                    | Another sound is called #airhorn. Choose another name, or open #airhorn.               |
      | hype                       | There's a command called !hype. A sound and a command with one name would muddle chat  |
      | sounds                     | #sounds is ShowSteward's own: it answers with the link to your list of sounds.         |
      | big wow!                   | Only letters, numbers and dashes: "big wow!" has a space and a !. #big-wow would work. |
      | abcdefghijklmnopqrstuvwxyz | Up to 25 letters, numbers and dashes: this has 26.                                     |

  @core @sounds/name-length
  Scenario: A name can have 25 letters
    Given I have the sound "#bonk"
    When I rename the sound "#bonk" to "#abcdefghijklmnopqrstuvwxy"
    Then I have the sound "#abcdefghijklmnopqrstuvwxy"

  @core @sounds/long-file-cut
  Scenario Outline: Only the first part of a long <kind> is chosen
    Given I have the file "long one", with:
      | what   | is               |
      | Kind   | <kind>           |
      | Length | <length> seconds |
    When I choose the file "long one"
    Then I am told "This <kind> is <length> seconds long"
    And I am told "A <kind> plays up to <most> seconds, so the first <most> are chosen."
    And the sound "#long-one" has:
      | what                | is                       |
      | The part that plays | Its first <most> seconds |

    Examples:
      | kind  | length | most |
      | sound | 42     | 30   |
      | video | 20     | 15   |

  @core @sounds/file-refused
  Scenario Outline: A file that can't be a sound says why: <really>
    Given I have the file "clip", with:
      | what   | is       |
      | Really | <really> |
    When I choose the file "clip"
    Then I am told "<words>"
    And there is no sound "#clip"

    Examples:
      | really                | words                              |
      | A video of 51 MB      | This video is too big to use       |
      | A sound of 11 MB      | This sound is too big to use       |
      | A video with no sound | This video has no sound            |
      | A picture             | This file isn't a sound or a video |

  @core @sounds/large-video-made-smaller
  Scenario: A 4K video can be a sound, as adding it makes it smaller
    Given I have the file "clip", with:
      | what   | is                     |
      | Really | A video of 3840 × 2160 |
    When I choose the file "clip"
    Then I have the sound "#clip"

  @screen @sounds/find-by-name @sounds/no-rewards-without-affiliate
  Scenario: I find a sound by part of its name, and am offered one I don't have
    Given my channel isn't an Affiliate
    And I have these sounds:
      | name      |
      | #airhorn  |
      | #bonk     |
      | #big-horn |
    When I open the Sounds page
    And I type "yeet" in "Find a sound by its name"
    Then the page says "No sound is called #yeet"
    And I can press "Add #yeet"
    When I type "horn" in "Find a sound by its name"
    Then the list has:
      | sound     |
      | #airhorn  |
      | #big-horn |
    When I open the sound "#airhorn"
    Then the page says "Channel point rewards need Twitch Affiliate or Partner."

  @screen @sounds/delete-sound-asks
  Scenario: I am asked before a sound is deleted, and told what becomes of its reward
    Given I have these sounds:
      | name     | its reward on Twitch |
      | #bonk    | None                 |
      | #airhorn | Honk                 |
    When I open the sound "#bonk"
    And I press "Delete"
    Then I am asked "Delete #bonk?"
    And the page says "The file stays in your media library."
    When I answer "Keep it"
    Then ShowSteward isn't asked to do anything
    When I open the sound "#airhorn"
    And I press "Delete"
    Then I am asked "Delete #airhorn?"
    And the page says:
      | words                                                                                                                                                                |
      | Its channel point reward "Honk" is deleted from Twitch too. Viewers whose redemptions are still waiting get their points back. The file stays in your media library. |

  @core @sounds/deleted-sound-gone @sounds/file-gone
  Scenario: A deleted sound leaves its file, and a sound stays when its file has gone
    Given my overlay is open in OBS
    And I have these sounds:
      | name     | file        |
      | #airhorn | airhorn.wav |
      | #bonk    | bonk.wav    |
    When I delete the sound "#airhorn"
    And Kettle_Kat says "#airhorn" in chat
    Then viewers hear nothing
    And there is no sound "#airhorn"
    And I have the file "airhorn.wav"
    When the file "bonk.wav" can't be found
    And ShowSteward restarts
    Then the sound "#bonk" has:
      | what    | is                                                            |
      | Problem | The file is no longer in your media library. Choose it again. |

  @core @sounds/most-sounds
  Scenario: There can be 500 sounds and no more
    Given I have the sound "#bonk"
    And I have 500 sounds
    When I duplicate the sound "#bonk"
    Then I am told "You have 500 sounds, the most there can be. Delete one first."
    And I have 500 sounds

  @screen @sounds/add-greyed-at-500
  Scenario: Add a sound is greyed at 500 sounds
    Given I have 500 sounds
    When I open the Sounds page
    Then I can't press "Add a sound", as "You have 500 sounds, the most there can be. Delete one to add another."
