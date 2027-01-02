Feature: Rules that change things in OBS

  Background:
    Given in OBS these are:
      | what                      | is               |
      | the scene on air          | Gameplay         |
      | the filter "Red alert"    | off, on "Webcam" |
      | the filter "Sepia"        | off, on "Logo"   |
      | the text "Boss name"      | Boss             |
      | the video "Boss intro"    | stopped          |
      | the VLC list "Playlist"   | stopped          |
      | the picture "Logo"        | logo.png         |
      | the sound "Desktop Audio" | 100%             |

  @core @9h/scene-switch-runs-all
  Scenario: Switching scene sets off a whole boss fight
    Given I have the rule "Boss fight", with:
      | what         | is                                                        |
      | When it runs | My OBS scene changes                                      |
      | Step         | Turn on "Red alert" on "Webcam", and back after 2 minutes |
      | Step         | Set "Boss name" to "Boss time"                            |
      | Step         | Restart "Boss intro"                                      |
      | Step         | Set "Desktop Audio" to 60%                                |
    When I switch to the scene "Boss room"
    Then the filter "Red alert" on "Webcam" is on
    And in OBS, "Boss name" is "Boss time"
    And in OBS, "Boss intro" is "playing from the start"
    And in OBS, "Desktop Audio" is "60%"
    When 2 minutes pass
    Then the filter "Red alert" on "Webcam" is off
    And in OBS, "Boss name" is "Boss time"

  @core @9h/change-image-file @obs/volume-slides @obs/text-uses-chat-words
  Scenario: A command puts a viewer's words, a picture and a volume into OBS
    Given I have the command "!boss", with:
      | what | is                                       |
      | Step | Set "Boss name" to "Boss: {args}"        |
      | Step | Change "Logo" to "winner.png"            |
      | Step | Set "Desktop Audio" to 60% over 1 second |
    When Kettle_Kat says "!boss Ender Dragon" in chat
    Then in OBS, "Boss name" is "Boss: Ender Dragon"
    And in OBS, "Logo" is "winner.png"
    And the file "winner.png" is as I left it
    When 1 second passes
    Then "Desktop Audio" came down in small steps in OBS
    And in OBS, "Desktop Audio" is "60%"

  @core @obs/filter-the-other-way
  Scenario: A filter is turned the other way each time
    Given I have the rule "Boss fight", with:
      | what | is                             |
      | Step | Turn "Red alert" the other way |
    When the rule "Boss fight" runs
    Then the filter "Red alert" on "Webcam" is on
    When the rule "Boss fight" runs
    Then the filter "Red alert" on "Webcam" is off

  @core @obs/media-played-and-stopped
  Scenario Outline: A video is played, paused, restarted and stopped
    Given in OBS, "Boss intro" is "<before>"
    And I have the rule "Boss fight", with:
      | what | is     |
      | Step | <step> |
    When the rule "Boss fight" runs
    Then in OBS, "Boss intro" is "<after>"

    Examples:
      | before  | step                 | after                     |
      | paused  | Play "Boss intro"    | playing from where it was |
      | playing | Pause "Boss intro"   | paused where it was       |
      | playing | Restart "Boss intro" | playing from the start    |
      | playing | Stop "Boss intro"    | stopped                   |

  @core @9h/test-changes-nothing
  Scenario Outline: Testing a rule changes nothing in OBS
    Given I have the rule "Boss fight", with:
      | what | is     |
      | Step | <step> |
    When I test the rule "Boss fight"
    Then nothing changes in OBS
    And I am told 'Test run: <words>'

    Examples:
      | step                                                      | words                                                                 |
      | Turn on "Red alert" on "Webcam", and back after 2 minutes | would turn on "Red alert" on "Webcam", then turn it back after 120 s. |
      | Switch to "BRB"                                           | would switch OBS to the scene "BRB".                                  |
      | Change "Logo" to "winner.png"                             | would change "Logo" to "winner.png".                                  |
      | Set "Desktop Audio" to 60%                                | would set "Desktop Audio" to 60%.                                     |
      | Stop "Boss intro"                                         | would stop "Boss intro" in OBS.                                       |
      | Start recording                                           | would ask you on the dashboard to start recording in OBS.             |

  @core @obs/source-shown-for-a-while @obs/run-twice-put-back-once
  Scenario Outline: A source shown for a while goes back to how it was, however often the rule runs
    Given the source "Webcam" <is or isn't> hidden in the scene "Gameplay"
    And I have the rule "Hello", with:
      | what | is                           |
      | Step | Show "Webcam" for 10 seconds |
    When the rule "Hello" runs
    And 6 seconds pass
    And the rule "Hello" runs
    And 9 seconds pass
    Then the source "Webcam" isn't hidden in the scene "Gameplay"
    When 1 second passes
    Then the source "Webcam" <is or isn't> hidden in the scene "Gameplay"

    Examples:
      | is or isn't |
      | is          |
      | isn't       |

  @core @obs/lasting-change-wins
  Scenario: A lasting change is not undone
    Given I have the rule "Boss fight", with:
      | what | is                                                        |
      | Step | Turn on "Red alert" on "Webcam", and back after 2 minutes |
    And I have the rule "Red for good", with:
      | what | is                              |
      | Step | Turn on "Red alert" on "Webcam" |
    When the rule "Boss fight" runs
    And the rule "Red for good" runs
    And 2 minutes pass
    Then the filter "Red alert" on "Webcam" is on

  @core @obs/put-back-once-obs-is-there
  Scenario Outline: What a rule changed for a while is put back once OBS is there again
    Given the source "Webcam" is hidden in the scene "Gameplay"
    And I have the rule "Hello", with:
      | what | is                           |
      | Step | Show "Webcam" for 10 seconds |
    When the rule "Hello" runs
    And 3 seconds pass
    Then the source "Webcam" isn't hidden in the scene "Gameplay"
    When <OBS is away>
    And 10 seconds pass
    And <OBS is back>
    Then the source "Webcam" is hidden in the scene "Gameplay"

    Examples:
      | OBS is away                               | OBS is back                                    |
      | OBS closes                                | OBS opens                                      |
      | OBS begins to change its scene collection | OBS has finished changing its scene collection |

  @core @obs/put-back-on-closing
  Scenario Outline: What a rule changed for a while is put back straight away when it is cut short
    Given the source "Webcam" is hidden in the scene "Gameplay"
    And I have the rule "Hello", with:
      | what | is                           |
      | Step | Show "Webcam" for 10 seconds |
    When the rule "Hello" runs
    And 3 seconds pass
    Then the source "Webcam" isn't hidden in the scene "Gameplay"
    When <it is cut short>
    Then the source "Webcam" is hidden in the scene "Gameplay"

    Examples:
      | it is cut short         |
      | I close ShowSteward     |
      | I stop the rule "Hello" |

  @core @obs/step-says-why @obs/file-on-another-network
  Scenario Outline: A step that can't be done changes nothing and says why
    Given I have the rule "Boss fight", with:
      | what | is     |
      | Step | <step> |
    When the rule "Boss fight" runs
    Then nothing changes in OBS
    And Activity says '<why>'

    Examples:
      | step                                                 | why                                                                                                                                                            |
      | Switch to "BRB"                                      | ShowSteward could not switch the scene. OBS has no scene called "BRB"; it may have been renamed or removed. Choose the scene again in this rule                |
      | Show "Ghost" in "Gameplay"                           | ShowSteward could not show the source. There is no source called "Ghost" in the scene "Gameplay"                                                               |
      | Turn on "Blur" on "Webcam"                           | "Webcam" has no filter called "Blur"; it may have been renamed or removed. Choose it again in this rule                                                        |
      | Set "Logo" to "Boss time"                            | "Logo" is not a text source in OBS. Choose a Text source in this rule                                                                                          |
      | Change "Playlist" to "winner.png"                    | "Playlist" is a VLC Video Source, which plays a list. Use an Image or Media Source in OBS for this step                                                        |
      | Restart "Logo"                                       | "Logo" is not a media source in OBS. Choose a Media Source in this rule                                                                                        |

    @windows
    Examples:
      | step                                                 | why                                                                                                                                                            |
      | Change "Logo" to a file on a computer somewhere else | ShowSteward could not change the file of "Logo". Its file is on a computer outside your own network. Copy the file to this PC and choose it again in this rule |

  @core @9h/recording-chapters @obs/chapter-not-added
  Scenario Outline: A rule adds a chapter without asking, or says why there is none
    Given <how OBS is>
    And I have the rule "Boss fight", with:
      | what | is                                   |
      | Step | Add a recording chapter "Boss fight" |
    When the rule "Boss fight" runs
    Then the recording has <chapters> called "Boss fight"
    And I am not asked anything
    And Activity has:
      | line   |
      | <line> |

    Examples:
      | how OBS is                       | chapters   | line                                                                                                                                                                     |
      | OBS is recording as "Hybrid MP4" | 1 chapter  | Chapter "Boss fight" added to the recording · from "Boss fight"                                                                                                          |
      | OBS isn't recording              | 0 chapters | Chapter "Boss fight" not added: OBS isn't recording, so there is no recording to add a chapter to.                                                                       |
      | OBS is recording as "MKV"        | 0 chapters | Chapter "Boss fight" not added: OBS adds chapters only while it records as Hybrid MP4. In OBS, choose Hybrid MP4 under Settings › Output › Recording › Recording Format. |
      | OBS is too old for chapters      | 0 chapters | Chapter "Boss fight" not added: Recording chapters need a newer OBS, with its WebSocket server at version 5.5 or later. Update OBS to add chapters.                      |

  @core @obs/rule-while-obs-closed @obs/chapter-while-obs-closed
  Scenario: What a rule couldn't do while OBS was closed isn't done later
    Given I have the rule "Boss fight", with:
      | what | is                                   |
      | Step | Add a recording chapter "Boss fight" |
      | Step | Switch to "BRB"                      |
    When OBS closes
    And 5 seconds pass
    And the rule "Boss fight" runs
    Then Activity says "ShowSteward could not add the chapter. OBS is not open (and 1 more step)"
    When OBS opens
    And OBS starts recording as "Hybrid MP4"
    Then the scene on air is "Gameplay"
    And the recording has 0 chapters called "Boss fight"

  @screen @9h/new-obs-steps @9h/filter-step-choices @obs/recording-step-says-it-asks @obs/only-text-sources-offered
  Scenario: Choosing a step for OBS, and what in OBS it is for
    Given I have the rule "Boss fight" open
    When I press "Add a step"
    Then the list has these steps under:
      | group         | step                          |
      | On stream     | Save a replay and play it     |
      | OBS           | Turn a filter on or off       |
      | OBS           | Set a text source's text      |
      | OBS           | Change an image or media file |
      | OBS           | Play, pause or restart media  |
      | OBS           | Set a source's volume         |
      | OBS recording | Start or stop recording       |
      | OBS recording | Add a recording chapter       |
    And "Start or stop recording" says "Asks you on the dashboard each time."
    When I choose "Turn a filter on or off"
    And I choose "Webcam" for "OBS source the filter is on"
    Then I can choose these for "Filter":
      | choice    |
      | Red alert |
    And the page says "The lists come from OBS. Only filters on that source are offered."
    When I press "Add a step"
    And I choose "Set a text source's text"
    Then I can choose these for "OBS text source":
      | choice    |
      | Boss name |

  @screen @9h/other-steps-worded @obs/image-step-worded @obs/replay-step-worded
  Scenario: Each step reads as what it will do
    Given I have the rule "Boss fight" open
    When I add the steps:
      | step                          | with                                                  |
      | Turn a filter on or off       | "Red alert" on "Webcam", on, and back after 2 minutes |
      | Set a text source's text      | "Boss name", "Boss time"                              |
      | Play, pause or restart media  | "Boss intro", Restart                                 |
      | Set a source's volume         | "Desktop Audio", 60%, over 1 second                   |
      | Start or stop recording       | Start                                                 |
      | Add a recording chapter       | "Boss fight"                                          |
      | Change an image or media file | "Logo", and "winner.png" chosen with "Choose…"        |
      | Save a replay and play it     |                                                       |
    Then the steps of the rule read:
      | step                                 | under it                                                 |
      | Turn on "Red alert" on "Webcam"      | OBS filter · back after 2 minutes                        |
      | Set "Boss name" to "Boss time"       | OBS text source                                          |
      | Restart "Boss intro"                 | OBS media source · plays it from the start               |
      | Set "Desktop Audio" to 60%           | OBS source volume · over 1 second                        |
      | Start recording                      | Asks you on the dashboard first                          |
      | Add a recording chapter "Boss fight" | Only while OBS records as Hybrid MP4 · never asks        |
      | Change "Logo" to "winner.png"        | OBS image source · the file stays where it is on this PC |
      | Save a replay and play it            | Full-screen effects lane · waits for OBS to save it      |
    And "Play it on stream" is on
    When I press "Save"
    Then ShowSteward is asked to "Save the rule"
