Feature: Files that can't be added

  @core @15/photoshop-file-refused @15/repeating-svg-refused
  Scenario Outline: I am told why it can't be used
    Given I have the file "<file>", with:
      | what   | is     |
      | Really | <what> |
    When I add the file "<file>"
    Then the file "<file>" isn't added
    And I am told "<words>"

    Examples:
      | file       | what                                                                  | words                                                                                                                                                                            |
      | card.psd   | a Photoshop file                                                      | Photoshop files cannot be used here. Export it as a PNG with a see-through background, then drop that in.                                                                        |
      | card.svg   | a few hundred bytes that draw the same shapes thousands of times over | This SVG draws the same shapes too many times over, so it cannot be used safely. Export it as a PNG, then add that.                                                              |
      | card.svg   | a drawing with a script in it                                         | This SVG has scripts, links to other files or embedded web content, so it cannot be used safely. Export it as a PNG, then add that.                                              |
      | card.png   | empty                                                                 | The file is empty.                                                                                                                                                               |
      | card.exe   | a program                                                             | Programs cannot be added.                                                                                                                                                        |
      | card.png   | a program                                                             | Programs cannot be added.                                                                                                                                                        |
      | card.zip   | a zip file                                                            | Zip files and other archives cannot be added. Unpack it and add the pictures, videos or sounds inside.                                                                           |
      | card.pdf   | a PDF                                                                 | PDF files cannot be used here. Export the page as a PNG, then add that.                                                                                                          |
      | cards      | a folder                                                              | That is a folder, not a file. Choose the pictures, videos or sounds inside it.                                                                                                   |
      | card.txt   | a text file                                                           | ShowSteward could not tell what kind of file this is. Pictures (PNG, JPEG, WebP, GIF, SVG), videos (WebM, MP4), sounds (MP3, OGG, WAV) and fonts (TTF, OTF, WOFF2) can be added. |
      | card.png   | a PNG of 26 MB                                                        | Pictures can be at most 25 MB; this one is 26 MB.                                                                                                                                |
      | scream.wav | a WAV of 51 MB                                                        | Sounds can be at most 50 MB; this one is 51 MB.                                                                                                                                  |
      | plumbo.ttf | a font of 21 MB                                                       | Fonts can be at most 20 MB; this one is 21 MB.                                                                                                                                   |
      | scream.mp3 | an MP3 of 11 minutes                                                  | This is longer than 10 minutes, the most a sound or video can be.                                                                                                                |
      | card.png   | deleted a moment ago                                                  | ShowSteward could not find or open that file.                                                                                                                                    |
      | clip.mov   | a damaged video                                                       | ShowSteward could not open this file to convert it. It may be damaged, or use a kind of video or sound FFmpeg cannot read.                                                       |

  @core @media/too-big-to-add
  Scenario: The biggest there can be are added, and one bad file doesn't stop the others
    When I add these files:
      | name            | kind                                       |
      | Pink card.png   | a PNG of 25 MB                             |
      | sketch.psd      | a Photoshop file                           |
      | Goat scream.mp3 | an MP3 of 10 minutes                       |
      | Rings.svg       | a drawing that uses one circle three times |
    Then my files are:
      | name            |
      | Rings.svg       |
      | Goat scream.mp3 |
      | Pink card.png   |

  @core @media/no-room-for-a-file
  Scenario: My disk is full
    Given I added the file "Pink card.png"
    And I have the file "Party card.png"
    And my disk is full
    When I add the file "Party card.png"
    Then the file "Party card.png" isn't added
    And I am told "ShowSteward could not save the media library. Check there is space on the disk, then try again."
    When I delete the file "Pink card.png"
    Then the file "Pink card.png" is added
    When my disk has room again
    And ShowSteward restarts
    Then my files are:
      | name          |
      | Pink card.png |
